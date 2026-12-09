import { api, todayBR } from './api.js';
import { JEREMIAS_SVG, TURTLE_SVG } from './avatars.js';
import { registerSW, pushState, enablePush, chime } from './push.js';
import { applyCustomRoles, canReports } from './ui.js';
import { I, state, isManager, isReviewer, $, esc, face, toast, busy, hideTip, ROLES, sheetOpen, theme, feature, menuHidden, ico } from './ui.js';
import { viewConfig } from './settings.js';
import { mountJeremias, viewIA } from './jeremias.js';
import { viewAgenda } from './agenda.js';
import { google } from './google.js';
import { viewClientes } from './clientes.js';
import { viewPosts, viewRedes } from './posts.js';
import { viewOnboarding } from './onboarding.js';
import { viewAutomacoes } from './automacoes.js';
import { newTaskSheet, taskSheet } from './tasks.js';
import { viewVisao, viewHoje, viewPainel, viewFluxo, viewRanking, viewChat, viewEnergia, viewEquipe, viewPerfil, viewMais, viewRelatorios, viewSatisfacao } from './views.js';
import { viewSaldos, viewFinanceiro, loadLowBalances, lowBalancePopup, isAdsTeam } from './admin.js';

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } }
};

// ---------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------
async function start() {
  state.render = render;
  render.badges = () => loadLowBalances().then(updateBadges);
  const RESET = new URLSearchParams(location.search).has('reset') || /type=recovery/.test(location.hash);
  api.onAuth((s, ev) => {
    if (ev === 'PASSWORD_RECOVERY') { renderNewPassword(); return; }
    if (!s && !RESET) { state.me = null; renderLogin(); }
  });
  const s = await api.session();
  if (RESET) { if (s) renderNewPassword(); else renderLogin('Este link de redefinição expirou ou já foi usado. Peça um novo em "Esqueci minha senha".'); }
  else if (s) await enter(); else renderLogin();
  registerSW();
  setInterval(maybeJeremias, 30_000);
  setInterval(async () => {
    if (state.me && todayBR() !== state.today) {
      state.today = todayBR(); state.date = state.today; state.painelDate = state.today;
      await api.rollover().catch(() => {}); render();
    }
  }, 60_000);
}

// lembra o menu aberto (sobrevive a recarregar a página)
const TAB_KEY = 'elvt-tab';
function readTab() { try { return localStorage.getItem(TAB_KEY); } catch { return null; } }
function saveTab() { try { localStorage.setItem(TAB_KEY, state.tab); } catch { /* */ } }

// avisos de tarefa que mudou de etapa: pop-up com som (o push no celular vem pelo service worker)
let ntUnsub = null;
function startNotices() {
  if (ntUnsub || !api.subscribeNotices) return;
  ntUnsub = api.subscribeNotices(state.me.id, (n) => {
    // conversa já aberta na tela: não precisa de aviso
    if (n?.stage === 'conversa' && document.querySelector(`#sheet-root .ts-pane[data-pane="conversa"][data-root="${n.root_id}"]:not([hidden])`)) return;
    if (n?.stage === 'conversa' && n.root_id) { state.unread = { ...(state.unread || {}), [n.root_id]: (state.unread?.[n.root_id] || 0) + 1 }; window.dispatchEvent(new CustomEvent('elvt:unread')); }
    taskPopup(n);
  });
}
async function openTask(id, tab) {
  try { const t = await api.taskById(id); if (t) taskSheet(t, undefined, { tab }); else toast('Essa tarefa não está mais disponível.'); }
  catch (e) { toast(e.message); }
}
function taskPopup(n) {
  if (!n) return;
  let box = document.querySelector('.tn-stack');
  if (!box) { box = document.createElement('div'); box.className = 'tn-stack'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'tn-pop card rise';
  el.innerHTML = `<b></b><p></p><div class="two">${n.task_id ? `<button class="btn btn-red btn-sm" data-n="open">${n.stage === 'conversa' ? 'Abrir conversa' : 'Abrir tarefa'} ${I.arrow}</button>` : n.stage === 'estrela' ? `<button class="btn btn-red btn-sm" data-n="rank">Ver ranking ${I.arrow}</button>` : ''}<button class="btn btn-ghost btn-sm" data-n="x">Fechar</button></div>`;
  el.querySelector('b').textContent = n.title || 'Tarefa mudou de etapa';
  el.querySelector('p').textContent = n.body || '';
  box.prepend(el);
  [...box.children].slice(4).forEach((x) => x.remove());
  chime();
  if (navigator.vibrate) navigator.vibrate([90, 50, 90]);
  el.onclick = (ev) => {
    const b = ev.target.closest('[data-n]'); if (!b) return;
    el.remove();
    if (b.dataset.n === 'open' && n.task_id) openTask(n.task_id, n.stage === 'conversa' ? 'conversa' : undefined);
    if (b.dataset.n === 'rank') { state.tab = 'ranking'; render(); }
    if (n.stage === 'estrela') api.me().then((m) => { state.me = m; }).catch(() => {});
  };
  setTimeout(() => el.remove(), 60e3);
}

// atualização em tempo real: quando alguém mexe numa tarefa, recarrega a tela
let rtTimer = null, rtPending = false, rtUnsub = null;
// dados novos chegaram em segundo plano (a tela abriu com o que estava guardado): redesenha sem piscar
let freshTimer = null;
window.addEventListener('elvt:fresh', () => {
  clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    if (!['visao', 'fluxo', 'agenda'].includes(state.tab)) return;
    if (sheetOpen || document.querySelector('.rep-view, .onb, .jer-wrap, input:focus, textarea:focus') || document.body.classList.contains('is-dragging')) return;
    refreshView(true, true);
  }, 150);
});
function startRealtime() {
  if (rtUnsub || !api.subscribeTasks) return;
  rtUnsub = api.subscribeTasks((type) => {
    if (type !== 'tasks') return;
    if (!['visao', 'fluxo', 'agenda'].includes(state.tab)) return;
    clearTimeout(rtTimer);
    rtTimer = setTimeout(() => {
      if (sheetOpen || document.querySelector('.rep-view, .onb, .jer-wrap') || document.body.classList.contains('is-dragging')) { rtPending = true; return; }
      refreshView(true);
    }, 700);
  });
  window.addEventListener('elvt:sheet-closed', () => { if (rtPending) { rtPending = false; refreshView(true); } });
}

async function enter() {
  try { state.me = await api.me(); } catch (e) { renderLogin(e.message); return; }
  if (state.me.role === 'pendente' || state.me.active === false) { renderWaiting(); return; }
  // tudo em paralelo: virada do dia, equipe, clientes, configurações e Google
  const [, people, clients, settings] = await Promise.all([api.rollover().catch(() => {}), api.profiles(), api.clients().catch(() => []), api.settings().catch(() => ({})), google.load()]);
  [state.people, state.clients, state.settings] = [people, clients, settings];
  applyCustomRoles(state.settings);
  state.tab = new URLSearchParams(location.search).get('tab') || readTab() || 'visao';
  render();
  const jq = new URLSearchParams(location.search).get('jer');
  if (jq !== null) { const qs = new URLSearchParams(location.search); qs.delete('jer'); history.replaceState(null, '', `${location.pathname}${qs.toString() ? '?' + qs : ''}${location.hash}`); setTimeout(() => showJeremias({ slot: jq || undefined, force: true }), 1200); }
  else setTimeout(maybeJeremias, 4000);
  startRealtime();
  startNotices();
  // adianta os dados das outras telas principais, para abrirem na hora
  setTimeout(() => { if (isReviewer()) api.pipeline().catch(() => {}); }, 1500);
  const tq = new URLSearchParams(location.search).get('task');
  if (tq) { const qs = new URLSearchParams(location.search); const tt = qs.get('ttab') || undefined; qs.delete('task'); qs.delete('ttab'); history.replaceState(null, '', `${location.pathname}${qs.toString() ? '?' + qs : ''}${location.hash}`); setTimeout(() => openTask(tq, tt), 900); }
  // saldo baixo nas contas de anúncios (admin e gestor de tráfego)
  if (isAdsTeam()) loadLowBalances().then(() => { updateBadges(); if (feature('alerta_saldo')) lowBalancePopup((tab) => { state.tab = tab; render(); }); });
}

// ---------------------------------------------------------------------
// Login (centralizado, logo menor e perto do título)
// ---------------------------------------------------------------------
function renderLogin(err = '') {
  $('#app').className = 'app';
  document.querySelectorAll('.jia-fab, .jia-pop, .acct-menu').forEach((e) => e.remove());
  $('#app').innerHTML = `
    <div class="login"><div class="login-box">
      <img class="logo" src="assets/img/logo.svg" alt="Elevate">
      <h1>Seu dia,<br><span class="red">organizado.</span></h1>
      <p class="sub">Entre para registrar as demandas de hoje e acompanhar o time.</p>
      <form id="login-form" novalidate>
        <div class="field"><label for="email">E-mail</label><input class="input" id="email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="pass">Senha</label><div class="pass-wrap"><input class="input" id="pass" type="password" autocomplete="current-password" required><button type="button" class="pass-eye" id="pass-eye" aria-label="Mostrar senha" aria-pressed="false">${EYE}</button></div></div>
        <div class="err" id="login-err">${esc(err)}</div>
        <button class="btn btn-red" type="submit">Entrar ${I.arrow}</button>
        <button type="button" class="linkish forgot" id="forgot">Esqueci minha senha</button>
        ${api.demo ? '<p class="muted" style="font-size:12px;margin-top:14px;text-align:center;line-height:1.5">Modo demonstração: qualquer senha.<br>admin@ · gestora@ · designer@ · social@ · trafego@elevate.com</p>' : ''}
      </form>
    </div></div>`;
  $('#pass-eye').onclick = (e) => {
    const inp = $('#pass'), b = e.currentTarget, show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.innerHTML = show ? EYE_OFF : EYE; b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha'); inp.focus();
  };
  $('#forgot').onclick = () => renderForgot($('#email').value.trim());
  $('#login-form').onsubmit = (e) => {
    e.preventDefault();
    busy(e.target.querySelector('button[type=submit]'), async () => {
      try { await api.signIn($('#email').value.trim(), $('#pass').value); await enter(); }
      catch (er) {
        const em = $('#email').value.trim();
        if (/not confirmed|não confirmado/i.test(er.message)) {
          $('#login-err').innerHTML = `Seu e-mail ainda não foi confirmado. Confira a caixa de entrada e o spam. <button type="button" class="linkish forgot" id="resend" style="display:inline;margin:6px 0 0">Reenviar e-mail de confirmação</button>`;
          $('#resend').onclick = async () => { try { await api.resendConfirmation(em); $('#login-err').textContent = `Enviamos um novo e-mail de confirmação para ${em}.`; } catch (e2) { $('#login-err').textContent = /rate|seconds/i.test(e2.message) ? 'Aguarde um minuto antes de pedir outro e-mail.' : e2.message; } };
        } else $('#login-err').textContent = /invalid login|credentials/i.test(er.message) ? 'E-mail ou senha incorretos.' : er.message;
      }
    });
  };
}

// "Esqueci minha senha": manda um link por e-mail
function renderForgot(email = '') {
  $('#app').innerHTML = `
    <div class="login"><div class="login-box">
      <img class="logo" src="assets/img/logo.svg" alt="Elevate">
      <h1>Esqueceu a senha<span class="red">?</span></h1>
      <p class="sub">Digite o e-mail da sua conta. Vamos enviar um link para você criar uma senha nova.</p>
      <form id="fg-form" novalidate>
        <div class="field"><label for="fg-email">E-mail</label><input class="input" id="fg-email" type="email" autocomplete="username" required value="${esc(email)}"></div>
        <div class="err" id="fg-err"></div>
        <button class="btn btn-red" type="submit">Enviar link ${I.arrow}</button>
        <button type="button" class="linkish forgot" id="fg-back">Voltar para o login</button>
      </form>
    </div></div>`;
  $('#fg-back').onclick = () => renderLogin();
  $('#fg-form').onsubmit = (e) => {
    e.preventDefault();
    const em = $('#fg-email').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(em)) return ($('#fg-err').textContent = 'Digite um e-mail válido.');
    busy(e.target.querySelector('button[type=submit]'), async () => {
      try {
        await api.resetPassword(em);
        $('.login-box').innerHTML = `<img class="logo" src="assets/img/logo.svg" alt="Elevate"><h1>Confira seu e-mail<span class="red">.</span></h1>
          <p class="sub">Se existir uma conta com <b>${esc(em)}</b>, enviamos um link para criar uma senha nova. Ele vale por 1 hora. Olhe também a caixa de spam.</p>
          <button class="btn btn-ghost" id="fg-ok">Voltar para o login</button>`;
        $('#fg-ok').onclick = () => renderLogin();
      } catch (er) { $('#fg-err').textContent = /rate|seconds|many/i.test(er.message) ? 'Aguarde um minuto antes de pedir outro link.' : er.message; }
    });
  };
}

// chegou pelo link do e-mail: cria a senha nova
function renderNewPassword() {
  $('#app').className = 'app';
  $('#app').innerHTML = `
    <div class="login"><div class="login-box">
      <img class="logo" src="assets/img/logo.svg" alt="Elevate">
      <h1>Crie sua senha nova<span class="red">.</span></h1>
      <p class="sub">Use pelo menos 8 caracteres, com letras e números.</p>
      <form id="np-form" novalidate>
        <div class="field"><label for="np1">Senha nova</label><input class="input" id="np1" type="password" autocomplete="new-password" required></div>
        <div class="field"><label for="np2">Repita a senha nova</label><input class="input" id="np2" type="password" autocomplete="new-password" required></div>
        <div class="err" id="np-err"></div>
        <button class="btn btn-red" type="submit">Salvar e entrar ${I.arrow}</button>
      </form>
    </div></div>`;
  $('#np-form').onsubmit = (e) => {
    e.preventDefault();
    const a = $('#np1').value, b = $('#np2').value;
    const bad = passwordProblem(a, b); if (bad) return ($('#np-err').textContent = bad);
    busy(e.target.querySelector('button'), async () => {
      try {
        await api.updatePassword(a);
        history.replaceState(null, '', location.pathname);
        toast('Senha alterada! Bem-vindo de volta.');
        await enter();
      } catch (er) { $('#np-err').textContent = er.message; }
    });
  };
}
export function passwordProblem(a, b) {
  if (a.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(a) || !/\d/.test(a)) return 'Use letras e números na senha.';
  if (a !== b) return 'As duas senhas não são iguais.';
  return '';
}

const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.6-7 10-7c2.1 0 3.9.7 5.4 1.7M22 12s-3.6 7-10 7c-2.1 0-3.9-.7-5.4-1.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';

function renderWaiting() {
  $('#app').className = 'app';
  $('#app').innerHTML = `
    <div class="login"><div class="login-box">
      <img class="logo" src="assets/img/logo.svg" alt="Elevate">
      <h1>Quase lá<span class="red">.</span></h1>
      <p class="sub">Sua conta ainda não tem um cargo definido. Peça ao administrador ou à gestora de projetos para liberar seu acesso.</p>
      <button class="btn btn-ghost" id="out">${I.out} Sair</button>
    </div></div>`;
  $('#out').onclick = () => api.signOut();
}

// ---------------------------------------------------------------------
// Estrutura: menu lateral (desktop) + barra inferior (celular)
// ---------------------------------------------------------------------
function menuGroups() {
  const me = state.me, rev = isReviewer(), mgr = isManager(), adm = me.role === 'admin';
  const g = [
    ['', [['visao', 'Visão Geral', I.home], ['agenda', 'Agenda', I.calendar], feature('ia_jeremias') && ['ia', 'Jeremias IA', I.spark]]],
    ['Produção', [rev && ['fluxo', 'Kanban', I.flow], rev && ['posts', 'Agendar posts', I.calendar], canReports() && ['relatorios', 'Relatórios', I.report], rev && ['satisfacao', 'Satisfação', I.star]]],
    ['Atendimento', [['clientes', 'Clientes', I.building], ['onboarding', 'Onboarding', I.spark]]],
    ['Social', [rev && ['redes', 'Redes conectadas', I.link], rev && ['automacoes', 'Automações', I.bolt]]],
    ['Equipe', [feature('ranking') && ['ranking', 'Ranking', I.trophy], ['chat', 'Chat da equipe', I.chat], mgr && ['energia', 'Energia do time', I.bolt]]],
    ['Gestão', [isAdsTeam() && ['saldos', 'Saldos de anúncios', I.wallet], adm && ['financeiro', 'Financeiro', I.cash], mgr && ['equipe', 'Equipe', I.team]]]
  ];
  if (adm) g[g.length - 1][1].push(['config', 'Configurações', I.gear]);
  return g.map(([l, it]) => [l, it.filter((x) => x && !menuHidden(x[0])).map(([k, lb, svg]) => [k, lb, ico(k, svg)])]).filter(([, it]) => it.length);
}
function menuItems() { return [...menuGroups().flatMap(([, it]) => it), ['perfil', 'Perfil', ico('perfil', I.user)]]; }

// menu da conta (canto superior direito): perfil, configurações, tema, sair
function openAcctMenu(anchor) {
  document.querySelector('.acct-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'acct-menu card';
  m.setAttribute('role', 'menu');
  const light = theme.get() === 'light';
  m.innerHTML = `<div class="am-head">${face(state.me, 40)}<div><b>${esc(state.me.name)}</b><small>${ROLES[state.me.role]} · ${I.star}${state.me.stars}</small></div></div>
    <button role="menuitem" data-am="perfil">${I.user}<span>Meu perfil</span></button>
    ${state.me.role === 'admin' ? `<button role="menuitem" data-am="config">${I.gear}<span>Configurações</span></button>` : ''}
    <button role="menuitem" data-am="tema" class="am-theme">${light ? I.moon : I.sun}<span>${light ? 'Tema escuro' : 'Tema claro'}</span></button>
    <button role="menuitem" data-am="sair">${I.out}<span>Sair</span></button>`;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = Math.min(280, innerWidth - 24);
  m.style.width = `${w}px`;
  m.style.top = `${r.bottom + 8}px`;
  m.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.right - w))}px`;
  if (r.left < innerWidth / 2) m.style.left = `${Math.max(12, r.left)}px`;
  const close = () => { m.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc_); };
  const out = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) close(); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc_); });
  m.onclick = (e) => {
    const b = e.target.closest('[data-am]'); if (!b) return;
    const a = b.dataset.am; close();
    if (a === 'sair') return api.signOut();
    if (a === 'tema') { theme.toggle(); return syncThemeBtn(); }
    state.tab = a; saveTab(); window.scrollTo(0, 0); render();
  };
  m.querySelector('button')?.focus();
}
function syncThemeBtn() {
  const b = document.querySelector('.appbar .theme-btn'); if (!b) return;
  const light = theme.get() === 'light';
  b.innerHTML = light ? I.moon : I.sun;
  b.title = light ? 'Mudar para o tema escuro' : 'Mudar para o tema claro';
  b.setAttribute('aria-label', b.title);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acct]'); if (b && state.me) { e.preventDefault(); e.stopPropagation(); openAcctMenu(b); }
}, true);

// botão "Atualizar" em todo menu: recarrega só a tela aberta
let currentView = null;
async function refreshView(silent = false, keepCache = false) {
  if (!currentView) return;
  if (!keepCache) api.clearCache?.();
  const y = window.scrollY;
  const kb = document.querySelector('.kanban'); const kx = kb ? kb.scrollLeft : 0;
  try { await currentView(); } catch (e) { if (!silent) toast(e.message); }
  addRefreshButton(); updateBadges();
  window.scrollTo(0, y);
  const kb2 = document.querySelector('.kanban'); if (kb2) kb2.scrollLeft = kx;
  if (!silent) toast('Atualizado.');
}
function addRefreshButton() {
  const head = document.querySelector('#view .top, #view .chat-head');
  if (!head || head.querySelector('.refresh-btn')) return;
  const b = document.createElement('button');
  b.className = 'icon-btn refresh-btn'; b.title = 'Atualizar'; b.setAttribute('aria-label', 'Atualizar');
  b.innerHTML = I.refresh;
  b.onclick = async () => { b.classList.add('spin'); await refreshView(); b.classList.remove('spin'); };
  head.appendChild(b);
}
window.addEventListener('elvt:refresh', () => refreshView(true));

// contador de contas com saldo baixo no menu
function updateBadges() {
  const n = (state.lowBalances || []).length;
  document.querySelectorAll('.side [data-tab="saldos"], .nav [data-tab="mais"], .menu-list [data-go="saldos"]').forEach((b) => {
    b.querySelector('.badge')?.remove();
    if (n) { const s = document.createElement('span'); s.className = 'badge'; s.textContent = n; b.appendChild(s); }
  });
}

async function render() {
  if (!state.me) return;
  hideTip();
  const items = menuItems();
  const fourth = isReviewer() && !menuHidden('fluxo') ? ['fluxo', 'Fluxo', I.flow] : ['chat', 'Chat', I.chat];
  const bottom = [['visao', 'Início', I.home], ['agenda', 'Agenda', I.calendar], ['nova', '', I.plus], fourth, ['mais', 'Mais', I.more]];
  const inBottom = new Set(bottom.map((b) => b[0]));
  const moreGroups = [...menuGroups(), ['Conta', [['perfil', 'Meu perfil', ico('perfil', I.user)]]]]
    .map(([l, it]) => [l, it.filter(([k]) => !inBottom.has(k))]).filter(([, it]) => it.length);
  const onMore = state.tab === 'mais' || (!inBottom.has(state.tab));

  $('#app').className = `app shell${store.get('elvt-side-mini') === '1' ? ' mini' : ''}`;
  $('#app').innerHTML = `
    <aside class="side">
      <button class="side-toggle" id="side-toggle" aria-label="Recolher ou abrir o menu" title="Recolher menu">${I.back}</button>
      ${state.settings?.company?.logo_url ? `<img class="logo logo-co" src="${esc(state.settings.company.logo_url)}" alt="${esc(state.settings.company.name || 'Logo')}">` : '<img class="logo logo-full" src="assets/img/logo.svg" alt="Elevate"><img class="logo-mark" src="assets/img/simbolo-branco.svg" alt="Elevate">'}
      <button class="btn btn-red new" data-tab="nova">${I.plus} Nova tarefa</button>
      <nav aria-label="Menu principal">
        ${menuGroups().map(([l, it]) => `${l ? `<div class="lbl">${l}</div>` : ''}${it.map(([k, lb, ic]) => `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}" title="${lb}">${ic}<span>${lb}</span></button>`).join('')}`).join('')}
      </nav>
    </aside>
    <header class="appbar">
      <button class="icon-btn theme-btn"></button>
      <button class="acct" data-acct aria-haspopup="menu"><span class="av-slot">${face(state.me, 36)}</span><span class="acct-t"><b>${esc(state.me.name)}</b><small>${ROLES[state.me.role]}</small></span>${I.down}</button>
    </header>
    <main id="view"></main>
    <nav class="nav" aria-label="Menu">${bottom.map(([k, l, ic]) => k === 'nova'
      ? `<button class="plus" data-tab="nova" aria-label="Nova tarefa">${ic}</button>`
      : `<button data-tab="${k}" class="${(k === 'mais' ? onMore : state.tab === k) ? 'on' : ''}">${ic}<span>${l}</span></button>`).join('')}
    </nav>`;
  $('#side-toggle').onclick = () => {
    const mini = !$('#app').classList.contains('mini');
    $('#app').classList.toggle('mini', mini); store.set('elvt-side-mini', mini ? '1' : '0');
  };
  syncThemeBtn();
  $('.appbar .theme-btn').onclick = () => { theme.toggle(); syncThemeBtn(); };
  $('#app').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    if (b.dataset.tab === 'nova') return newTaskSheet();
    if (b.dataset.tab === 'clientes') state.clientId = null;
    state.tab = b.dataset.tab; saveTab(); window.scrollTo(0, 0); render();
  }));
  const views = {
    hoje: viewHoje, painel: viewPainel, fluxo: viewFluxo, ranking: viewRanking, chat: viewChat,
    energia: viewEnergia, equipe: viewEquipe, perfil: viewPerfil, relatorios: viewRelatorios, satisfacao: viewSatisfacao, config: viewConfig, ia: viewIA, visao: viewVisao, agenda: viewAgenda, clientes: viewClientes, posts: viewPosts, redes: viewRedes, onboarding: () => viewOnboarding(), automacoes: viewAutomacoes, saldos: viewSaldos, financeiro: () => viewFinanceiro(), mais: () => viewMais(moreGroups)
  };
  if (state.tab !== 'relatorios') state.relClient = null;
  if ((state.tab === 'saldos' && !isAdsTeam()) || (state.tab === 'financeiro' && state.me.role !== 'admin')) state.tab = 'visao';
  if ((['fluxo', 'satisfacao'].includes(state.tab) && !isReviewer()) || (state.tab === 'relatorios' && !canReports()) || (['energia', 'equipe'].includes(state.tab) && !isManager())) state.tab = 'visao';
  if (state.tab === 'hoje' || state.tab === 'painel') state.tab = 'visao';
  if (!views[state.tab] || (state.tab !== 'mais' && state.tab !== 'perfil' && !menuItems().some(([k]) => k === state.tab))) state.tab = 'visao';
  saveTab();
  currentView = views[state.tab];
  try { await views[state.tab](); } catch (e) { toast(e.message); }
  mountJeremias();
  addRefreshButton();
  updateBadges();
}

// ---------------------------------------------------------------------
// Jeremias: cobra como estão as demandas de hora em hora, das 8h às 18h, de segunda a sexta (todo mundo).
// Com o CRM aberto: pop-up com som. Com o CRM fechado: notificação push (função jeremias-push).
// ---------------------------------------------------------------------
const JER_MSGS = [
  (n) => `E aí, ${n}! Como estão as demandas por aí? ☕`,
  (n) => `Toc, toc! Jeremias passando pra saber: tudo nos trilhos, ${n}?`,
  (n) => `${n}, checagem relâmpago ⚡ Como está o andamento?`,
  (n) => `Ei, ${n}! As demandas estão voando ou de boa? ✈️`,
  (n) => `Pausa rápida, ${n}: como vai a lista de hoje?`,
  (n) => `Jeremias na área! 👋 Tudo certo com as entregas, ${n}?`,
  (n) => `${n}, me conta: o dia está rendendo? 🚀`,
  (n) => `Hora do check-in! Como estão as coisas, ${n}?`,
  (n) => `Passando só pra dar um alô, ${n}. Demandas em dia? 😄`,
  (n) => `${n}, bora ver: tá fluindo ou tá travando? 🧩`,
  (n) => `Opa, ${n}! Como está a energia por aí? 🔋`
];
const JER_FIRST = { 8: 'bom dia! ☀️ Bora começar o dia com tudo?', 12: 'já já é hora do almoço 🍽️ Como estão as demandas até aqui?', 18: 'reta final do dia! 🏁 Ficou tudo certo hoje?' };
function brNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return { hour, slot: `${p.year}-${p.month}-${p.day}T${hour}`, workday: !['Sat', 'Sun'].includes(p.weekday) && hour >= 8 && hour <= 18 };
}
const jerKey = () => `elvt-jer-slot-${state.me?.id}`;
function jerMessage(hour) {
  const n = String(state.me?.name || '').split(' ')[0] || 'pessoal';
  return JER_FIRST[hour] ? `${n}, ${JER_FIRST[hour]}` : JER_MSGS[(hour + n.length) % JER_MSGS.length](n);
}
function maybeJeremias() {
  if (!state.me || !feature('lembrete_jeremias') || document.hidden) return;
  const t = brNow();
  if (!t.workday || store.get(jerKey()) === t.slot) return;
  if ($('.onb') || $('.jer-wrap') || $('#sheet-root').children.length) return; // tenta de novo no próximo minuto
  showJeremias({ slot: t.slot, body: jerMessage(t.hour) });
}

export async function showJeremias(d = {}) {
  if (!state.me || $('.jer-wrap')) return;
  const t = brNow();
  const slot = d.slot || t.slot;
  if (!d.force && store.get(jerKey()) === slot) return;
  const ps = (await pushState().catch(() => ({ state: 'unsupported' }))).state;
  const el = document.createElement('div');
  el.className = 'jer-wrap';
  el.innerHTML = `<div class="jer card glow" role="dialog" aria-modal="true" aria-labelledby="jer-q">
    <div class="face">${JEREMIAS_SVG}</div>
    <div class="from">Mensagem de<b>Jeremias</b></div>
    <p id="jer-q">${esc(d.body || jerMessage(t.hour))}</p>
    <div class="two">
      <button class="btn btn-ghost" data-a="devagar">${TURTLE_SVG} Devagar hoje</button>
      <button class="btn btn-red" data-a="ok">Tudo certo!</button>
    </div>
    ${ps === 'off' || ps === 'ios-install' ? `<button class="linkish jer-push" data-a="push">🔔 ${ps === 'off' ? 'Receber no celular, mesmo com o CRM fechado' : 'Como receber no iPhone'}</button>` : ''}
  </div>`;
  document.body.appendChild(el);
  chime();
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'push') {
      if (ps === 'ios-install') return toast('No iPhone: toque em Compartilhar → Adicionar à Tela de Início. Abra o CRM pelo ícone e ative em Perfil.');
      try { if (await enablePush()) b.remove(); } catch (er) { toast(er.message); }
      return;
    }
    store.set(jerKey(), slot);
    el.remove();
    try { await api.pulse(b.dataset.a); } catch { /* segue mesmo assim */ }
    toast(b.dataset.a === 'ok' ? 'Boa! O Jeremias ficou feliz 🎉' : 'Tudo bem, um passo de cada vez 🐢');
  };
}

// a notificação chegou com o CRM aberto, ou a pessoa tocou nela
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
  if (e.data?.type === 'jeremias' && state.me && feature('lembrete_jeremias') !== false) showJeremias({ slot: e.data.slot, body: e.data.body, force: e.data.open });
  if (e.data?.type === 'reuniao' && state.me) meetingPopup(e.data);
  if (e.data?.type === 'goto' && state.me) { state.tab = e.data.tab; render(); }
  if (e.data?.type === 'tarefa' && state.me && e.data.task) openTask(e.data.task, e.data.stage === 'conversa' ? 'conversa' : undefined);
});

// aviso de reunião com o CRM aberto: pop-up com som e botão para entrar
function meetingPopup(d) {
  document.querySelector('.meet-pop')?.remove();
  const el = document.createElement('div');
  el.className = 'meet-pop card rise';
  el.innerHTML = `<b>${esc(d.title || 'Reunião')}</b><p>${esc(d.body || '')}</p>
    <div class="two">${d.url ? `<a class="btn btn-red btn-sm" href="${esc(d.url)}" target="_blank" rel="noopener">${I.camera} Entrar na reunião</a>` : ''}
    <button class="btn btn-ghost btn-sm" data-m="agenda">Ver agenda</button><button class="btn btn-ghost btn-sm" data-m="x">Fechar</button></div>`;
  document.body.appendChild(el);
  chime();
  el.onclick = (ev) => {
    const b = ev.target.closest('[data-m], a'); if (!b) return;
    if (b.dataset.m === 'agenda') { state.tab = 'agenda'; render(); }
    el.remove();
  };
  setTimeout(() => el.remove(), 5 * 60e3);
}

start();

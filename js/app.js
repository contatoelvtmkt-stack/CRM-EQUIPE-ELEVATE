import { api, todayBR } from './api.js';
import { JEREMIAS_SVG, TURTLE_SVG } from './avatars.js';
import { JEREMIAS_EVERY_MIN } from './config.js';
import { I, state, isManager, isReviewer, $, esc, face, toast, busy, hideTip, ROLES, sheetOpen, theme, feature, menuHidden, ico } from './ui.js';
import { viewConfig } from './settings.js';
import { mountJeremias, viewIA } from './jeremias.js';
import { viewAgenda } from './agenda.js';
import { google } from './google.js';
import { viewClientes } from './clientes.js';
import { viewPosts, viewRedes } from './posts.js';
import { viewOnboarding } from './onboarding.js';
import { viewAutomacoes } from './automacoes.js';
import { newTaskSheet } from './tasks.js';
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
  api.onAuth((s) => { if (!s) { state.me = null; renderLogin(); } });
  const s = await api.session();
  if (s) await enter(); else renderLogin();
  setInterval(maybeJeremias, 60_000);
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

// atualização em tempo real: quando alguém mexe numa tarefa, recarrega a tela
let rtTimer = null, rtPending = false, rtUnsub = null;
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
  await api.rollover().catch(() => {});
  [state.me, state.people, state.clients, state.settings] = await Promise.all([api.me(), api.profiles(), api.clients().catch(() => []), api.settings().catch(() => ({}))]);
  await google.load();
  state.tab = readTab() || 'visao';
  render();
  setTimeout(maybeJeremias, 4000);
  startRealtime();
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
        ${api.demo ? '<p class="muted" style="font-size:12px;margin-top:14px;text-align:center;line-height:1.5">Modo demonstração: qualquer senha.<br>admin@ · gestora@ · designer@ · social@ · trafego@elevate.com</p>' : ''}
      </form>
    </div></div>`;
  $('#pass-eye').onclick = (e) => {
    const inp = $('#pass'), b = e.currentTarget, show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.innerHTML = show ? EYE_OFF : EYE; b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha'); inp.focus();
  };
  $('#login-form').onsubmit = (e) => {
    e.preventDefault();
    busy(e.target.querySelector('button'), async () => {
      try { await api.signIn($('#email').value.trim(), $('#pass').value); await enter(); }
      catch (er) { $('#login-err').textContent = er.message; }
    });
  };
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
    ['Produção', [rev && ['fluxo', 'Kanban', I.flow], rev && ['posts', 'Agendar posts', I.calendar], rev && ['relatorios', 'Relatórios', I.report], rev && ['satisfacao', 'Satisfação', I.star]]],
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
async function refreshView(silent = false) {
  if (!currentView) return;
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
  if ((['fluxo', 'relatorios', 'satisfacao'].includes(state.tab) && !isReviewer()) || (['energia', 'equipe'].includes(state.tab) && !isManager())) state.tab = 'visao';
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
// Jeremias: a cada 2 horas pergunta como estão as demandas (menos admin/gestora)
// ---------------------------------------------------------------------
function maybeJeremias() {
  if (!state.me || !feature('lembrete_jeremias') || isManager() || document.hidden || $('.onb') || $('.jer-wrap') || $('#sheet-root').children.length) return;
  const key = `elvt-jer-${state.me.id}`;
  const last = Number(store.get(key) || 0);
  if (!last) { store.set(key, String(Date.now())); return; } // começa a contar a partir do 1º acesso
  if (Date.now() - last >= (Number(feature('lembrete_min')) || JEREMIAS_EVERY_MIN) * 60_000) showJeremias();
}

export function showJeremias() {
  const el = document.createElement('div');
  el.className = 'jer-wrap';
  el.innerHTML = `<div class="jer card glow" role="dialog" aria-modal="true" aria-labelledby="jer-q">
    <div class="face">${JEREMIAS_SVG}</div>
    <div class="from">Mensagem de<b>Jeremias</b></div>
    <p id="jer-q">Tudo certo com as demandas, pessoal? Como está o andamento?</p>
    <div class="two">
      <button class="btn btn-ghost" data-a="devagar">${TURTLE_SVG} Devagar hoje</button>
      <button class="btn btn-red" data-a="ok">Tudo certo!</button>
    </div>
  </div>`;
  document.body.appendChild(el);
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    store.set(`elvt-jer-${state.me.id}`, String(Date.now()));
    el.remove();
    try { await api.pulse(b.dataset.a); } catch { /* segue mesmo assim */ }
    toast(b.dataset.a === 'ok' ? 'Boa! O Jeremias ficou feliz.' : 'Tudo bem, um passo de cada vez 🐢');
  };
}

start();

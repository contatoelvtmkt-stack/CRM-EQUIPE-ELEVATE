// Clientes: escolher um cliente e ver tudo sobre ele no CRM
import { api, todayBR, addDays } from './api.js';
import {
  I, STAGE, state, $, esc, toast, busy, face, person, firstName, clientColor, isReviewer, isManager, fmtShort, ago, emptyBox
} from './ui.js';
import { taskSheet } from './tasks.js';
import { clientSheet, brl, LOGO, isAdsTeam } from './admin.js';
import { openReport, starsHtml } from './views.js';
import { periodLabel } from './report.js';
import { eventSheet, EV_KINDS } from './agenda.js';
import { onboardingSendSheet, onbUrl } from './onboarding.js';
import { google } from './google.js';

const view = () => document.getElementById('view');
const TZ = 'America/Sao_Paulo';
const hm = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
let q = '';

const logo = (c, size = 48) => `<span class="client-logo cl-logo" style="width:${size}px;height:${size}px;--cc:${clientColor(c) || 'var(--line-hi)'}">${c.logo_url ? `<img src="${esc(c.logo_url)}" alt="">` : `<b>${esc((c.name || '?').slice(0, 2).toUpperCase())}</b>`}</span>`;

export async function viewClientes() {
  if (state.clientId && state.clients.some((c) => c.id === state.clientId)) return clientePage(state.clientId);
  state.clientId = null;
  const pipe = isReviewer() ? await api.pipeline().catch(() => []) : [];
  const open = (id) => pipe.filter((t) => t.client_id === id && t.stage !== 'concluido').length;
  const draw = () => {
    const list = state.clients.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()));
    $('#cl-grid').innerHTML = list.length ? list.map((c, i) => `
      <button class="cl-card card rise" style="--i:${i}" data-c="${c.id}">
        ${logo(c, 52)}
        <span class="info"><b>${esc(c.name)}</b>
          <small>${c.ig_username || c.instagram ? '@' + esc(c.ig_username || c.instagram) : 'Instagram não vinculado'}</small>
          <span class="cl-nets">${c.ig_user_id ? `<i title="Instagram">${LOGO.instagram}</i>` : ''}${c.fb_page_id ? `<i title="Facebook">${LOGO.facebook}</i>` : ''}${c.ad_account_id ? `<i title="Meta Ads" class="w">${LOGO.meta}</i>` : ''}</span></span>
        ${isReviewer() ? `<span class="cl-open"><b>${open(c.id)}</b><small>em aberto</small></span>` : ''}
      </button>`).join('') : emptyBox('Nenhum cliente encontrado.');
  };
  view().innerHTML = `
    <header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
      <div class="hello"><small>${state.clients.length} clientes ativos</small><h1>Clientes</h1></div>
      ${isManager() ? `<button class="icon-btn" id="cl-add" aria-label="Novo cliente" title="Novo cliente">${I.plus}</button>` : ''}</header>
    <div class="page">
      <div class="search rise"><span>${I.search}</span><input class="input" id="cl-q" placeholder="Buscar cliente" value="${esc(q)}" aria-label="Buscar cliente"></div>
      <div class="cl-grid" id="cl-grid"></div>
    </div>`;
  draw();
  $('#cl-q').oninput = (e) => { q = e.target.value; draw(); };
  $('#cl-grid').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { state.clientId = b.dataset.c; clientePage(b.dataset.c); } };
  const add = $('#cl-add');
  if (add) add.onclick = async () => {
    const name = prompt('Nome do novo cliente:'); if (!name?.trim()) return;
    try { const c = await api.createClient(name.trim()); state.clients = await api.clients(); state.clientId = c.id; clientePage(c.id); } catch (er) { toast(er.message); }
  };
}

let tab = 'resumo';
async function clientePage(id) {
  const c = state.clients.find((x) => x.id === id);
  const rev = isReviewer(), adm = state.me.role === 'admin';
  const today = todayBR();
  const from = new Date(Date.now() - 120 * 864e5).toISOString(), to = new Date(Date.now() + 120 * 864e5).toISOString();
  const [pipe, mine, evs, reps, fbs, bals, plans, entries, onbs] = await Promise.all([
    rev ? api.pipeline().catch(() => []) : Promise.resolve([]),
    rev ? Promise.resolve([]) : api.tasks({ from: addDays(today, -120), to: addDays(today, 30), userId: state.me.id }).catch(() => []),
    api.events(from, to).catch(() => []),
    rev ? api.reports(id).catch(() => []) : Promise.resolve([]),
    rev ? api.feedbacks().catch(() => []) : Promise.resolve([]),
    isAdsTeam() ? api.adBalances().catch(() => []) : Promise.resolve([]),
    adm ? api.plans().catch(() => []) : Promise.resolve([]),
    adm ? api.entries(addDays(today, -365), addDays(today, 60)).catch(() => []) : Promise.resolve([]),
    rev ? api.onbForms().catch(() => []) : Promise.resolve([])
  ]);
  const cOnb = onbs.filter((f) => f.client_id === id);
  const tasks = (rev ? pipe : mine).filter((t) => t.client_id === id);
  const openT = tasks.filter((t) => t.stage !== 'concluido');
  const doneT = tasks.filter((t) => t.stage === 'concluido').sort((a, b) => (b.stage_at || '').localeCompare(a.stage_at || ''));
  const cEvs = evs.filter((e) => e.client_id === id);
  const upcoming = cEvs.filter((e) => e.starts_at >= new Date().toISOString());
  const cFb = fbs.filter((f) => f.client_id === id);
  const avg = cFb.length ? cFb.reduce((s, f) => s + f.stars, 0) / cFb.length : 0;
  const bal = bals.find((b) => b.client_id === id);
  const plan = plans.find((p) => p.client_id === id);
  const cEnt = entries.filter((e) => e.client_id === id);
  const approval = openT.filter((t) => t.stage === 'revisao_cliente').length;
  const TABS = [['resumo', 'Resumo'], ['tarefas', `Tarefas`], ['agenda', 'Agenda'], rev && ['relatorios', 'Relatórios'], rev && ['avaliacoes', 'Avaliações'], rev && ['onboarding', 'Onboarding'], ['redes', 'Redes'], adm && ['financeiro', 'Financeiro']].filter(Boolean);
  if (!TABS.some(([k]) => k === tab)) tab = 'resumo';

  view().innerHTML = `
    <div class="page cl-page" style="padding-top:18px">
      <button class="linkish cl-back" id="cl-back">${I.back} Todos os clientes</button>
      <header class="cl-head card rise" style="--cc:${clientColor(c) || 'var(--red)'}">
        ${logo(c, 72)}
        <div class="info"><small>Cliente</small><h1>${esc(c.name)}</h1>
          <span class="muted">${c.ig_username || c.instagram ? '@' + esc(c.ig_username || c.instagram) : 'Instagram não vinculado'}${c.fb_page_name ? ` · ${esc(c.fb_page_name)}` : ''}</span></div>
        <div class="cl-head-a"><button class="btn btn-ghost btn-sm" id="cl-drive">${google.logo} Acessar pasta no Drive</button>
        ${isManager() ? `<button class="btn btn-white btn-sm" id="cl-edit">${I.pencil} Editar</button>` : ''}</div>
      </header>
      <div class="cl-kpis">
        <div class="card kp"><small>Em aberto</small><b>${openT.length}</b></div>
        <div class="card kp"><small>Concluídas (90 dias)</small><b>${doneT.filter((t) => (t.stage_at || '') >= addDays(today, -90)).length}</b></div>
        ${rev ? `<div class="card kp"><small>Aguardando o cliente</small><b>${approval}</b></div>` : ''}
        ${rev ? `<div class="card kp"><small>Satisfação</small><b>${cFb.length ? avg.toFixed(1).replace('.', ',') : '—'}</b>${cFb.length ? `<span class="stars-mini">${starsHtml(Math.round(avg))}</span>` : ''}</div>` : ''}
        ${bal ? `<div class="card kp ${bal.low ? 'low' : ''}"><small>Saldo de anúncios</small><b>${bal.available == null ? '—' : brl(bal.available)}</b></div>` : ''}
        ${adm && plan ? `<div class="card kp"><small>Plano</small><b>${plan.plan_type === 'avulso' ? 'Avulso' : brl(plan.plan_value)}</b><small>${esc(plan.plan_name || '')}</small></div>` : ''}
      </div>
      <nav class="tabs" id="cl-tabs">${TABS.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</nav>
      <div id="cl-body" style="margin-top:14px"></div>
    </div>`;

  const taskList = (l, empty) => l.length ? `<div class="list">${l.map((t, i) => `<button class="cl-task card rise" style="--i:${i}" data-t="${t.id}">
      <span class="dot s-${t.stage}"></span><span class="info"><b>${esc(t.title)}</b><small>${STAGE[t.stage]} · ${esc(firstName(person(t.assigned_to).name))} · prazo ${fmtShort(t.due_date)}</small></span>${I.arrow}</button>`).join('')}</div>` : emptyBox(empty);
  const body = {
    resumo: () => `
      <div class="cl-cols">
        <section><div class="section-title"><h2>Em andamento</h2><span>${openT.length}</span></div>${taskList(openT.slice(0, 6), 'Nada em andamento.')}</section>
        <section><div class="section-title"><h2>Próximos compromissos</h2><button class="linkish" id="cl-ev">${I.plus} Marcar</button></div>
          ${upcoming.length ? `<div class="vg-agenda card">${upcoming.slice(0, 6).map((e) => `<div class="vg-ev k-${e.kind}" data-ev="${e.id}"><span class="t" style="font-size:11px">${hm(e.starts_at)}</span><div><b>${esc(e.title)}</b><small>${EV_KINDS[e.kind]}</small></div>${e.meet_url ? `<a class="btn btn-white btn-sm" href="${esc(e.meet_url)}" target="_blank" rel="noopener">Entrar</a>` : ''}</div>`).join('')}</div>` : emptyBox('Nenhum compromisso marcado.')}
          <div class="section-title"><h2>Observações</h2></div>
          <div class="card cl-notes">${c.notes ? esc(c.notes) : '<span class="muted">Sem observações. Use "Editar" para registrar preferências, combinados e o briefing.</span>'}</div>
        </section>
      </div>`,
    tarefas: () => `<div class="section-title"><h2>Em aberto</h2><span>${openT.length}</span></div>${taskList(openT, 'Nada em aberto.')}
      <div class="section-title"><h2>Já feitas</h2><span>${doneT.length}</span></div>${taskList(doneT, 'Nenhuma tarefa concluída ainda.')}`,
    agenda: () => `<div class="section-title"><h2>Compromissos</h2><button class="linkish" id="cl-ev">${I.plus} Novo compromisso</button></div>
      ${cEvs.length ? `<div class="vg-agenda card">${cEvs.map((e) => `<div class="vg-ev k-${e.kind}" data-ev="${e.id}"><span class="t" style="font-size:11px">${hm(e.starts_at)}</span><div><b>${esc(e.title)}</b><small>${EV_KINDS[e.kind]}${e.location ? ' · ' + esc(e.location) : ''}</small></div>${e.meet_url ? `<a class="btn btn-white btn-sm" href="${esc(e.meet_url)}" target="_blank" rel="noopener">Entrar</a>` : ''}</div>`).join('')}</div>` : emptyBox('Nenhum compromisso com este cliente.')}`,
    relatorios: () => reps.length ? `<div class="list">${reps.map((r, i) => `<button class="cl-task card rise" style="--i:${i}" data-r="${r.id}"><span class="dot" style="background:#3d7be0"></span><span class="info"><b>${periodLabel(r.period_start, r.period_end)}</b><small>${r.kind === 'mensal' ? 'Mensal automático' : 'Por período'}</small></span>${I.arrow}</button>`).join('')}</div>` : emptyBox('Nenhum relatório gerado ainda. Gere em Relatórios.'),
    avaliacoes: () => cFb.length ? `<div class="list">${cFb.map((f) => `<div class="card fbk"><div class="fbk-h"><span class="stars-mini">${starsHtml(f.stars)}</span><small class="muted">${ago(f.updated_at)}</small></div>${f.comment ? `<p>“${esc(f.comment)}”</p>` : ''}${f.reports ? `<small class="muted">Relatório ${periodLabel(f.reports.period_start, f.reports.period_end)}</small>` : ''}</div>`).join('')}</div>` : emptyBox('O cliente ainda não avaliou nenhum relatório.'),
    onboarding: () => `<div class="section-title"><h2>Formulários de onboarding</h2><button class="linkish" id="cl-onb">${I.send} Enviar</button></div>
      ${cOnb.length ? cOnb.map((f) => `<div class="card ob-ans" style="padding:14px;margin-top:10px"><h3>${esc(f.name)} <span class="ob-st s-${f.status === 'concluido' ? 'ok' : 'env'}" style="width:auto;height:auto;margin-left:auto">${f.status === 'concluido' ? 'Concluído' : 'Aguardando'}</span></h3>
        ${f.steps.map((st) => st.questions.map((qq) => `<div class="ob-a"><small>${esc(qq.label)}</small><div>${(() => { const v = f.answers?.[qq.id]; if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">Sem resposta</span>'; if (qq.type === 'arquivo') return v.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join('<br>'); return Array.isArray(v) ? v.map(esc).join(', ') : esc(String(v)); })()}</div></div>`).join('')).join('')}
        ${f.status !== 'concluido' ? `<p class="muted" style="font-size:12px;margin-top:8px">Link: ${esc(onbUrl(f.token))}</p>` : `<p class="muted" style="font-size:12px;margin-top:8px">Aceite de ${esc(f.consent_name || '')}</p>`}</div>`).join('') : emptyBox('Nenhum onboarding enviado para este cliente.')}`,
    redes: () => `<div class="list">
      <div class="card cl-net"><span class="net-ic">${LOGO.instagram}</span><span class="info"><b>Instagram</b><small>${c.ig_user_id ? `@${esc(c.ig_username || c.instagram || '')} · publicação automática ativa` : 'Não vinculado'}</small></span><span class="tag ${c.ig_user_id ? 'ok' : ''}">${c.ig_user_id ? 'Conectado' : 'Pendente'}</span></div>
      <div class="card cl-net"><span class="net-ic">${LOGO.facebook}</span><span class="info"><b>Facebook</b><small>${c.fb_page_id ? esc(c.fb_page_name || 'Página vinculada') : 'Não vinculado'}</small></span><span class="tag ${c.fb_page_id ? 'ok' : ''}">${c.fb_page_id ? 'Conectado' : 'Pendente'}</span></div>
      <div class="card cl-net"><span class="net-ic w">${LOGO.meta}</span><span class="info"><b>Meta Ads</b><small>${c.ad_account_id ? esc(c.ad_account_name || c.ad_account_id) : 'Não vinculada'}</small></span><span class="tag ${c.ad_account_id ? 'ok' : ''}">${c.ad_account_id ? 'Conectado' : 'Pendente'}</span></div>
      ${isManager() ? `<button class="btn btn-white" id="cl-link">${I.link} Vincular contas da Meta</button>` : ''}</div>`,
    financeiro: () => `<div class="list">${cEnt.length ? cEnt.map((e) => `<div class="card cl-task"><span class="dot" style="background:${e.kind === 'custo' ? 'var(--red)' : '#2fb37a'}"></span><span class="info"><b>${esc(e.description)}</b><small>${e.status === 'pago' ? 'Pago' : 'Em aberto'} · vence ${fmtShort(e.due_date)}</small></span><b>${brl(e.amount)}</b></div>`).join('') : emptyBox('Sem lançamentos deste cliente.')}</div>`
  };
  const drawBody = () => { $('#cl-body').innerHTML = body[tab](); };
  drawBody();
  $('#cl-back').onclick = () => { state.clientId = null; viewClientes(); };
  $('#cl-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; tab = b.dataset.t; view().querySelectorAll('#cl-tabs button').forEach((x) => x.classList.toggle('on', x === b)); drawBody(); };
  $('#cl-drive').onclick = async () => {
    if (c.drive_folder_url) return window.open(c.drive_folder_url, '_blank', 'noopener');
    const url = prompt(`Cole o link da pasta do Drive de ${c.name}:\n(no Drive, abra a pasta → Compartilhar → Copiar link)`);
    if (!url) return;
    if (!/^https:\/\/(drive|docs)\.google\.com\//.test(url.trim())) return toast('Esse não parece um link do Google Drive.');
    try { await api.updateClient(c.id, { drive_folder_url: url.trim() }); state.clients = await api.clients(); toast('Pasta vinculada.'); window.open(url.trim(), '_blank', 'noopener'); clientePage(id); } catch (er) { toast(er.message); }
  };
  const ed = $('#cl-edit'); if (ed) ed.onclick = () => clientSheet(c, async () => { state.clients = await api.clients(); clientePage(id); });
  $('#cl-body').onclick = async (e) => {
    if (e.target.closest('a')) return;
    const t = e.target.closest('[data-t]'); if (t) { const task = tasks.find((x) => x.id === t.dataset.t); if (task) taskSheet(task, () => clientePage(id)); return; }
    const ev = e.target.closest('[data-ev]'); if (ev) { eventSheet(cEvs.find((x) => x.id === ev.dataset.ev)); return; }
    if (e.target.closest('#cl-ev')) { eventSheet({ client_id: id, date: today }); return; }
    const r = e.target.closest('[data-r]'); if (r) { try { openReport(await api.report(r.dataset.r), () => {}); } catch (er) { toast(er.message); } return; }
    if (e.target.closest('#cl-onb')) { onboardingSendSheet(id); return; }
    if (e.target.closest('#cl-link')) clientSheet(c, async () => { state.clients = await api.clients(); clientePage(id); }, true);
  };
}


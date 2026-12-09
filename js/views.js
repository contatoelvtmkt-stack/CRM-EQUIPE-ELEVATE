import { pushCard, bindPushCard } from './push.js';
import { downloadPdf } from './pdf.js';
import { renderReport, periodLabel } from './report.js';
import { clientRow, clientSheet, goalsCard } from './admin.js';
import { api, todayBR, addDays, dominantColor } from './api.js';
import { AVATARS, avatarSVG, avatarName, runnerSVG, TURTLE_SVG } from './avatars.js';
import {
  I, ROLES, STAGES, STAGE, WD, SWATCH, state, isManager, isReviewer, person, clientName, $, esc, firstName, initials,
  dObj, fmtShort, fmtDay, weekStart, sortTasks, summary, saudacao, face, toast, openSheet, countUp, busy, emptyBox, hhmm, ago, isLate
, theme, feature, rich, fmtBar, PRIOS, clientColor, clientAvatar, ownerOf, ownerFace } from './ui.js';
import { taskCard, kCard, taskSheet, newTaskSheet, confirmJump } from './tasks.js';
import { donut, weekBars } from './charts.js';
import { datasEntre } from './datas.js';

const view = () => $('#view');
const seta = '<img class="seta-up" src="assets/img/seta.svg" alt="">';

const topBar = (sub, title, right = '') => `
  <header class="top rise">
    <button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta: perfil, tema e sair">${face(state.me, 46)}</button>
    <div class="hello"><small>${sub}</small><h1>${title}</h1></div>
    ${right || `<span class="star-pill" title="Estrelas acumuladas">${I.star}${state.me.stars}</span>`}
  </header>`;

function weekStrip(selected, weekTasks, id) {
  const ws = weekStart(selected);
  return `<div class="week rise" id="${id}" style="--i:1">${[...Array(7)].map((_, i) => {
    const d = addDays(ws, i);
    const list = weekTasks.filter((t) => t.task_date === d);
    const cls = ['day', d === selected && 'sel', d === todayBR() && 'today',
      list.length && 'has', list.length && list.every((t) => t.status === 'finalizada') && 'done'].filter(Boolean).join(' ');
    return `<button class="${cls}" data-d="${d}"><span>${WD[dObj(d).getUTCDay()]}</span><b>${dObj(d).getUTCDate()}</b><i></i></button>`;
  }).join('')}</div>`;
}

function weekDays(selected, week) {
  const ws = weekStart(selected);
  return [...Array(7)].map((_, i) => {
    const d = addDays(ws, i);
    const l = week.filter((t) => t.task_date === d);
    return { label: WD[dObj(d).getUTCDay()].slice(0, 3), full: fmtDay(d), total: l.length, done: l.filter((t) => t.status === 'finalizada').length, cur: d === selected };
  });
}

const heroBar = (c) => {
  const pct = (n) => (c.total ? (n / c.total) * 100 : 0);
  return `<div class="bar"><span class="f" style="width:${pct(c.finalizada)}%"></span><span class="p" style="width:${pct(c.incompleta)}%"></span><span class="n" style="width:${pct(c.nao_realizada)}%"></span><span class="a" style="width:${pct(c.em_alteracao)}%"></span></div>
    <div class="legend">
      <span><i style="background:var(--black)"></i>Finalizadas ${c.finalizada}</span>
      <span><i style="background:#cc0000"></i>Incompletas ${c.incompleta}</span>
      <span><i style="background:var(--tex)"></i>Não realizadas ${c.nao_realizada}</span>
      <span><i style="background:repeating-linear-gradient(135deg,var(--black) 0 2px,transparent 2px 4px)"></i>Em alteração ${c.em_alteracao}</span>
    </div>`;
};

function bindCommon() {
  view().querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { state.tab = b.dataset.go; state.render(); }));
  countUp(view());
}

// =====================================================================
// VISÃO GERAL (minhas demandas, agenda do dia, alertas, metas e time)
// =====================================================================
const EV_KIND = { reuniao: 'Reunião', gravacao: 'Gravação', entrega: 'Entrega', evento: 'Evento', outro: 'Compromisso' };
const hm = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const dayOfBR = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
export async function viewVisao() {
  const d = state.date;
  const today = todayBR();
  const ws = weekStart(d);
  const rev = isReviewer(), mgr = isManager();
  const dayStart = new Date(`${d}T00:00:00-03:00`).toISOString(), dayEnd = new Date(`${addDays(d, 1)}T00:00:00-03:00`).toISOString();
  const { google } = await import('./google.js');
  // Google Agenda não segura a tela: usa o que já tem guardado e atualiza quando chegar
  const gc = google._cache.get(`${dayStart}|${dayEnd}`);
  const gevs = gc?.v || [];
  if (google.connected() && !(gc && Date.now() - gc.t < 60000)) {
    google.events(dayStart, dayEnd).then((v) => {
      if (state.tab === 'visao' && state.date === d && JSON.stringify(v) !== JSON.stringify(gevs) && !document.querySelector('#sheet-root .sheet')) viewVisao();
    });
  }
  const goalsP = goalsCard().catch(() => '');
  const [week, evs, pipe, fbs, teamDay] = await Promise.all([
    api.tasks({ from: ws, to: addDays(ws, 6), userId: state.me.id }),
    api.events(dayStart, dayEnd).catch(() => []),
    rev ? api.pipeline().catch(() => []) : Promise.resolve([]),
    rev ? api.feedbacks().catch(() => []) : Promise.resolve([]),
    (rev || mgr) ? api.tasks({ date: d }).catch(() => []) : Promise.resolve([])
  ]);
  const gLinked = new Set(evs.map((e) => e.google_event_id).filter(Boolean));
  const list = week.filter((t) => t.task_date === d).sort(sortTasks);
  const c = summary(list);
  const late = week.filter((t) => isLate(t) && t.task_date <= today).length;

  // agenda do dia: compromissos, posts e entregas, mais as datas comemorativas
  const myEvs = evs.filter((e) => !e.attendees?.length || e.attendees.includes(state.me.id) || e.created_by === state.me.id || mgr);
  const posts = pipe.filter((t) => t.post_at && dayOfBR(t.post_at) === d);
  const dues = (rev ? pipe : list).filter((t) => t.due_date === d && t.stage !== 'concluido' && t.status !== 'finalizada');
  const datas = datasEntre(d, addDays(d, 0));
  const agenda = [
    ...myEvs.map((e) => ({ t: e.all_day ? '' : hm(e.starts_at), sort: e.starts_at, kind: e.kind, title: e.title, sub: [clientName(e.client_id), e.location].filter(Boolean).join(' · '), meet: e.meet_url, ev: e.id })),
    ...gevs.filter((e) => !gLinked.has(e.id)).map((e) => ({ t: e.all_day ? '' : hm(e.starts_at), sort: e.starts_at, kind: 'google', title: e.title, sub: 'Google Agenda', meet: e.meet_url, gev: e.id })),
    ...posts.map((t) => ({ t: hm(t.post_at), sort: t.post_at, kind: 'post', title: t.title, sub: `${clientName(t.client_id) || 'Sem cliente'} · ${t.publish_status === 'publicado' ? 'publicado' : t.scheduled_at ? 'agendado' : 'post do dia'}`, task: t.id })),
    ...dues.map((t) => ({ t: '', sort: `${d}T23:59`, kind: 'entrega', title: t.title, sub: `Entrega de ${firstName(person(t.assigned_to).name)}${t.client_id ? ' · ' + clientName(t.client_id) : ''}`, task: t.id }))
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  // alertas
  const alerts = [];
  if (late) alerts.push(['late', `${late} demanda${late > 1 ? 's' : ''} atrasada${late > 1 ? 's' : ''}`, 'fluxo']);
  if (rev) {
    const internal = pipe.filter((t) => t.stage === 'revisao_interna').length;
    const client = pipe.filter((t) => t.stage === 'revisao_cliente').length;
    if (internal) alerts.push(['rev', `${internal} peça${internal > 1 ? 's' : ''} para revisão interna`, 'fluxo']);
    if (client) alerts.push(['cli', `${client} aguardando o cliente`, 'fluxo']);
    const week7 = new Date(Date.now() - 7 * 864e5).toISOString();
    const newFb = fbs.filter((f) => f.updated_at >= week7);
    if (newFb.length) alerts.push(['fb', `${newFb.length} avaliação${newFb.length > 1 ? 'ões' : ''} nova${newFb.length > 1 ? 's' : ''} de cliente`, 'satisfacao']);
  }
  const low = state.lowBalances || [];
  if (low.length) alerts.push(['bal', `${low.length} conta${low.length > 1 ? 's' : ''} de anúncio com saldo baixo`, 'saldos']);
  const ALERT_IC = { late: I.clock, rev: I.flow, cli: I.send, fb: I.star, bal: I.wallet };

  // time hoje
  let teamHtml = '';
  if (rev || mgr) {
    const tc = summary(teamDay);
    const dn = donut(tc);
    const rows = state.people.map((p) => ({ p, s: summary(teamDay.filter((t) => t.assigned_to === p.id)) })).filter((r) => r.s.total)
      .sort((a, b) => b.s.total - a.s.total);
    teamHtml = `<div class="section-title"><h2>Time hoje</h2><span>${tc.finalizada}/${tc.total} finalizadas</span></div>
      <section class="card chart-card rise">${dn.html}</section>
      <div class="list vg-team" style="margin-top:10px">${rows.map(({ p, s }, i) => `
        <div class="person card rise" style="--i:${i}">${face(p, 36)}<span class="info"><b><span>${esc(p.name)}</span><span class="muted" style="font-size:12px">${s.finalizada}/${s.total}</span></b>
          <div class="bar"><span class="f" style="width:${(s.finalizada / s.total) * 100}%"></span><span class="p" style="width:${(s.incompleta / s.total) * 100}%"></span><span class="n" style="width:${(s.nao_realizada / s.total) * 100}%"></span></div></span></div>`).join('') || '<p class="muted" style="font-size:13px">Sem demandas do time neste dia.</p>'}</div>`;
    state._vgDonut = dn;
  }
  const goalsHtml = await goalsP;

  view().innerHTML = `${topBar(`${saudacao()},`, esc(firstName(state.me.name)))}
    <div class="page">
      ${alerts.length ? `<div class="vg-alerts rise">${alerts.map(([k, txt, go]) => `<button class="vg-alert a-${k}" data-go="${go}">${ALERT_IC[k]}<span>${txt}</span>${I.arrow}</button>`).join('')}</div>` : ''}
      <div class="dash">
        <div class="col-a">
          ${weekStrip(d, week, 'vwk')}
          <section class="hero rise" style="--i:2;margin-top:14px">
            <div class="label"><b>${fmtDay(d)}</b><span>· suas demandas</span></div>
            <div class="big"><span data-count="${c.finalizada}">0</span><small>/${c.total} finalizadas</small></div>
            ${heroBar(c)}
            ${seta}
          </section>
          <div class="section-title"><h2>Minhas demandas</h2><span>${c.total - c.finalizada ? `${c.total - c.finalizada} em aberto` : c.total ? 'Tudo entregue' : ''}</span></div>
          <div class="list" id="list">${list.length ? list.map((t, i) => taskCard(t, { i })).join('') : emptyBox(d === today ? 'Nenhuma demanda para hoje.<br>Toque no <b class="red">+</b> para criar.' : 'Nenhuma demanda neste dia.')}</div>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Agenda do dia</h2><button class="linkish" data-go="agenda">Ver agenda ${I.arrow}</button></div>
          <section class="card vg-agenda rise">
            ${datas.map((x) => `<div class="vg-ev k-data"><span class="t">${I.spark}</span><div><b>${esc(x.name)}</b><small>Data comemorativa · bom para pauta</small></div></div>`).join('')}
            ${agenda.length ? agenda.map((a) => `<div class="vg-ev k-${a.kind}" ${a.task ? `data-task="${a.task}"` : ''} ${a.ev ? `data-ev="${a.ev}"` : ''} ${a.gev ? `data-gev="${esc(a.gev)}"` : ''}>
              <span class="t">${a.t || '—'}</span>
              <div><b>${esc(a.title)}</b><small>${a.kind === 'post' ? 'Post' : a.kind === 'google' ? '' : EV_KIND[a.kind] || 'Entrega'}${a.sub ? `${a.kind === 'google' ? '' : ' · '}${esc(a.sub)}` : ''}</small></div>
              ${a.meet ? `<a class="btn btn-white btn-sm" href="${esc(a.meet)}" target="_blank" rel="noopener">Entrar</a>` : ''}</div>`).join('')
              : (datas.length ? '' : '<p class="muted" style="font-size:13px;padding:6px 2px">Nada marcado para este dia.</p>')}
          </section>
          ${goalsHtml}
          ${teamHtml}
        </div>
      </div>
    </div>`;
  if (state._vgDonut) { state._vgDonut.bind(view()); state._vgDonut = null; }
  bindCommon();
  $('#vwk').onclick = (e) => { const b = e.target.closest('[data-d]'); if (b) { state.date = b.dataset.d; viewVisao(); } };
  $('#list').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) taskSheet(list.find((t) => t.id === b.dataset.id)); };
  view().querySelector('.vg-agenda').onclick = (e) => {
    if (e.target.closest('a')) return;
    const t = e.target.closest('[data-task]');
    if (t) { const task = [...pipe, ...list].find((x) => x.id === t.dataset.task); if (task) taskSheet(task); }
    const ge = e.target.closest('[data-gev]');
    if (ge) { import('./agenda.js').then((m) => m.googleEventSheet(gevs.find((x) => x.id === ge.dataset.gev))); return; }
    const ev = e.target.closest('[data-ev]');
    if (ev) { state.agendaFocus = ev.dataset.ev; state.tab = 'agenda'; state.render(); }
  };
}

// =====================================================================
// HOJE
// =====================================================================
export async function viewHoje() {
  const ws = weekStart(state.date);
  const week = await api.tasks({ from: ws, to: addDays(ws, 6), userId: state.me.id });
  const list = week.filter((t) => t.task_date === state.date).sort(sortTasks);
  const c = summary(list);
  const bars = weekBars(weekDays(state.date, week));
  view().innerHTML = `${topBar(`${saudacao()},`, esc(firstName(state.me.name)))}
    <div class="page">
      <div class="dash">
        <div class="col-a">
          ${weekStrip(state.date, week, 'wk')}
          <section class="hero rise" style="--i:2;margin-top:14px">
            <div class="label"><b>${fmtDay(state.date)}</b><span>· suas demandas</span></div>
            <div class="big"><span data-count="${c.finalizada}">0</span><small>/${c.total} finalizadas</small></div>
            ${heroBar(c)}
            ${seta}
          </section>
          <section class="card chart-card rise" style="--i:3;margin-top:12px"><h3>Sua semana <small>finalizadas por dia</small></h3>${bars.html}</section>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Demandas</h2><span>${c.total - c.finalizada ? `${c.total - c.finalizada} em aberto` : c.total ? 'Tudo entregue' : ''}</span></div>
          <div class="list" id="list">${list.length ? list.map((t, i) => taskCard(t, { i })).join('') : emptyBox(state.date === todayBR() ? 'Nenhuma demanda para hoje.<br>Toque no <b class="red">+</b> para criar.' : 'Nenhuma demanda neste dia.')}</div>
        </div>
      </div>
    </div>`;
  bars.bind(view());
  bindCommon();
  $('#wk').onclick = (e) => { const b = e.target.closest('[data-d]'); if (b) { state.date = b.dataset.d; viewHoje(); } };
  $('#list').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) taskSheet(list.find((t) => t.id === b.dataset.id)); };
}

// =====================================================================
// PAINEL
// =====================================================================
export async function viewPainel() {
  const d = state.painelDate;
  const ws = weekStart(d);
  const teamView = isReviewer();
  const week = await api.tasks({ from: ws, to: addDays(ws, 6), userId: teamView ? undefined : state.me.id });
  const day = week.filter((t) => t.task_date === d);
  const c = summary(day);
  const done = c.total ? Math.round((c.finalizada / c.total) * 100) : 0;
  const dn = donut(c);
  const bars = weekBars(weekDays(d, week));
  const kpi = (label, n, sw, i) => `<div class="kpi card rise" style="--i:${i}"><small><i style="background:${sw}"></i>${label}</small><b data-count="${n}">0</b></div>`;

  let peopleHtml = '';
  if (teamView) {
    const rows = state.people.map((p) => ({ p, s: summary(day.filter((t) => t.assigned_to === p.id)) }))
      .sort((a, b) => b.s.total - a.s.total || a.p.name.localeCompare(b.p.name));
    peopleHtml = `<div class="section-title"><h2>Equipe</h2><span>${fmtDay(d)}</span></div>
      <div class="list" id="ppl">${rows.map(({ p, s }, i) => `
        <button class="person card rise" style="--i:${i}" data-p="${p.id}">
          ${face(p, 44)}
          <span class="info">
            <b><span>${esc(p.name)}</span><span class="stars">${I.star}${p.stars}</span></b>
            <small>${ROLES[p.role]} · ${s.total ? `${s.finalizada}/${s.total} finalizadas` : 'sem demandas'}${s.late ? ` · <span class="red">${s.late} atrasada${s.late > 1 ? 's' : ''}</span>` : ''}</small>
            <div class="bar"><span class="f" style="width:${s.total ? (s.finalizada / s.total) * 100 : 0}%"></span><span class="p" style="width:${s.total ? (s.incompleta / s.total) * 100 : 0}%"></span><span class="n" style="width:${s.total ? (s.nao_realizada / s.total) * 100 : 0}%"></span></div>
          </span>
        </button>`).join('')}</div>`;
  }

  const goalsHtml = await goalsCard();
  view().innerHTML = `${topBar(teamView ? 'Acompanhamento diário' : 'Seu desempenho', 'Painel')}
    <div class="page">
      ${goalsHtml}
      ${weekStrip(d, week, 'pwk')}
      <div class="dash" style="margin-top:14px">
        <div class="col-a">
          <section class="hero rise" style="--i:2">
            <div class="label"><b>${fmtDay(d)}</b><span>· ${teamView ? 'time todo' : 'você'}</span></div>
            <div class="big"><span data-count="${done}">0</span><small>% concluído</small></div>
            ${heroBar(c)}
            ${seta}
          </section>
          <section class="card chart-card rise" style="--i:3;margin-top:12px"><h3>Status do dia <small>${c.total} demandas</small></h3>${dn.html}</section>
          <section class="card chart-card rise" style="--i:4;margin-top:12px"><h3>Semana <small>${fmtShort(ws)} – ${fmtShort(addDays(ws, 6))}</small></h3>${bars.html}</section>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Números</h2><span class="${c.late ? 'red' : ''}">${c.late} atrasada${c.late === 1 ? '' : 's'}</span></div>
          <div class="kpis">
            ${kpi('Finalizadas', c.finalizada, SWATCH.finalizada, 0)}${kpi('Incompletas', c.incompleta, SWATCH.incompleta, 1)}
            ${kpi('Não realizadas', c.nao_realizada, SWATCH.nao_realizada, 2)}${kpi('Em alteração', c.em_alteracao, SWATCH.em_alteracao, 3)}
          </div>
          ${peopleHtml}
        </div>
      </div>
    </div>`;
  dn.bind(view()); bars.bind(view());
  bindCommon();
  $('#pwk').onclick = (e) => { const b = e.target.closest('[data-d]'); if (b) { state.painelDate = b.dataset.d; viewPainel(); } };
  const ppl = $('#ppl');
  if (ppl) ppl.onclick = (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    personDaySheet(person(b.dataset.p), day.filter((t) => t.assigned_to === b.dataset.p));
  };
}

function personDaySheet(p, list) {
  openSheet(`
    <div class="sheet-head"><div style="display:flex;gap:12px;align-items:center">${face(p, 44)}<div><h2>${esc(p.name)}</h2><small class="muted">${ROLES[p.role]} · ${fmtDay(state.painelDate)}</small></div></div>
      <button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="list" id="pd">${list.length ? list.sort(sortTasks).map((t, i) => taskCard(t, { i })).join('') : emptyBox('Sem demandas neste dia.')}</div>
    ${isManager() ? `<div class="actions"><button class="btn btn-red" id="pd-new">${I.plus} Nova tarefa para ${esc(firstName(p.name))}</button></div>` : ''}`,
  (root, close) => {
    $('#pd', root).onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) { close(); taskSheet(list.find((t) => t.id === b.dataset.id)); } };
    const nb = $('#pd-new', root);
    if (nb) nb.onclick = () => { close(); newTaskSheet({ assigned_to: p.id, task_date: state.painelDate }); };
  });
}

// =====================================================================
// FLUXO DE CONTEÚDO (admin, gestora, social media)
// =====================================================================
export async function viewFluxo() {
  const all = await api.pipeline();
  const cutoff = new Date(Date.now() - 30 * 86400e3).toISOString();
  const items = all.filter((t) => t.stage !== 'concluido' || t.stage_at >= cutoff);
  view().innerHTML = `${topBar('Do briefing à postagem', 'Kanban', `<button class="icon-btn" id="fx-new" aria-label="Nova tarefa">${I.plus}</button>`)}
    <div class="page">
      <div class="grid-2 rise" style="--i:1;margin-top:10px;gap:8px;display:grid">
        <label class="search"><span class="sr">Pesquisar</span>${I.search}<input class="input" id="q" type="search" placeholder="Pesquisar tarefa, cliente ou pessoa" value="${esc(state.fluxoQuery)}"></label>
        <select class="input" id="fc" aria-label="Filtrar por cliente"><option value="">Todos os clientes</option>
          ${state.clients.map((c) => `<option value="${c.id}" ${state.fluxoClient === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <div class="kv-bar rise" style="--i:2"><div class="seg kv-seg" id="kv"><button type="button" data-v="quadro">${I.board} Quadro</button><button type="button" data-v="lista">${I.lines} Lista</button></div></div>
      <p class="drag-hint rise" style="--i:2"><span class="d-only">Arraste os cards entre as etapas para atualizar.</span><span class="m-only">Deslize para o lado para ver as etapas. Segure um card e arraste para mudar de etapa.</span></p>
      <div class="chips" id="chips"></div>
      <div class="kanban" id="kb"></div>
      <div class="kscroll" id="ksb" aria-hidden="true"><i></i></div>
      <div class="klist" id="kl" hidden></div>
    </div>`;
  const kview = () => { try { return localStorage.getItem('elvt-kview') || 'quadro'; } catch { return 'quadro'; } };
  const closedGroups = () => { try { return new Set(JSON.parse(localStorage.getItem('elvt-kclosed') || '[]')); } catch { return new Set(); } };
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const draw = () => {
    const q = norm(state.fluxoQuery);
    const f = items.filter((t) => (!state.fluxoClient || t.client_id === state.fluxoClient) &&
      (!q || norm(`${t.title} ${clientName(t.client_id)} ${person(t.assigned_to).name} ${ownerOf(t).name} ${t.description}`).includes(q)));
    const ord = (a, b) => {
      const pa = a.board_pos ?? null, pb = b.board_pos ?? null;
      if (pa === null && pb === null) return a.stage_at < b.stage_at ? 1 : -1;
      if (pa === null) return -1; if (pb === null) return 1;
      return pa - pb;
    };
    const by = Object.fromEntries(STAGES.map(([k]) => [k, f.filter((t) => t.stage === k).sort(ord)]));
    const lv = kview() === 'lista';
    $('#kv').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === kview()));
    $('#kb').hidden = lv; $('#kl').hidden = !lv; $('.drag-hint', view()).hidden = lv;
    if (lv) {
      const closed = closedGroups();
      const today = todayBR();
      $('#kl').innerHTML = STAGES.map(([k, l]) => `<section class="kl-g ${closed.has(k) ? 'closed' : ''}" data-k="${k}">
        <button class="kl-h" data-tog="${k}" aria-expanded="${!closed.has(k)}"><span class="kl-arr">${I.chev}</span><span class="kst">${l}</span><b>${by[k].length}</b></button>
        <div class="kl-rows">${by[k].map((t) => {
          const c = state.clients.find((x) => x.id === t.client_id);
          const p = ownerOf(t);
          const late = t.due_date && t.due_date < today && k !== 'concluido';
          return `<button class="kl-r" data-id="${t.id}"><span class="kl-dot"></span>
            <span class="kl-t"><span class="kl-title">${esc(t.title)}</span>${t.description ? `<span class="kl-ic" title="Tem detalhes">${I.lines}</span>` : ''}${c ? `<span class="kl-cl" style="--cc:${clientColor(c)}">${clientAvatar(c, 16)}${esc(c.name)}</span>` : ''}</span>
            <span class="kl-who" title="${esc(p.name)}">${ownerFace(t, 22)}<span>${esc(firstName(p.name))}</span></span>
            <span class="kl-pr p-${t.priority}" title="Prioridade">${I.flag}<span>${PRIOS[t.priority]}</span></span>
            <span class="kl-due ${late ? 'late' : ''}">${t.due_date ? fmtShort(t.due_date) : '—'}</span></button>`;
        }).join('') || `<p class="muted kl-empty">${q || state.fluxoClient ? 'Nada encontrado.' : 'Nada nesta etapa.'}</p>`}
          ${k === 'a_fazer' ? `<button class="kl-add" data-add>${I.plus} Adicionar tarefa</button>` : ''}</div></section>`).join('');
    }
    $('#chips').innerHTML = STAGES.map(([k, l]) => `<button data-k="${k}" class="${state.fluxoStage === k ? 'on' : ''}">${l}<b>${by[k].length}</b></button>`).join('');
    const mins = minCols();
    const kb = $('#kb');
    kb.style.gridTemplateColumns = '';
    kb.innerHTML = STAGES.map(([k, l]) => `<section class="kcol ${state.fluxoStage === k ? 'on' : ''} ${mins.has(k) ? 'min' : ''}" data-k="${k}">
      <div class="kcol-head"><span class="kst">${l}</span><b>${by[k].length}</b><button class="kmin" data-min="${k}" title="${mins.has(k) ? 'Abrir etapa' : 'Minimizar etapa'}" aria-label="${mins.has(k) ? 'Abrir' : 'Minimizar'} ${l}">${mins.has(k) ? I.plus : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M5 12h14"/></svg>'}</button></div>
      ${by[k].length ? by[k].map((t, i) => kCard(t, i)).join('') : `<p class="muted" style="font-size:13px;padding:14px 4px">${q || state.fluxoClient ? 'Nada encontrado.' : 'Nada nesta etapa.'}</p>`}
      ${k === 'a_fazer' ? `<button class="kadd" data-add>${I.plus} Nova tarefa</button>` : ''}
    </section>`).join('');
    syncBar();
  };
  // barra de rolagem horizontal sempre visível (presa no rodapé da tela, desenhada pelo CRM)
  const syncBar = () => {
    const kb = $('#kb'), sb = $('#ksb'); if (!kb || !sb) return;
    const over = kb.scrollWidth - kb.clientWidth;
    sb.hidden = kb.hidden || over <= 2;
    if (sb.hidden) return;
    const tw = sb.clientWidth, w = Math.max(40, tw * kb.clientWidth / kb.scrollWidth);
    const th = sb.firstElementChild;
    th.style.width = w + 'px';
    th.style.transform = `translateX(${(tw - w) * (kb.scrollLeft / over)}px)`;
  };
  draw();
  fluxoDraw = draw;
  if (api.unreadComments) api.unreadComments().then((u) => { state.unread = u; if (fluxoDraw === draw) draw(); }).catch(() => {});
  if (!unreadHooked) { unreadHooked = true; window.addEventListener('elvt:unread', () => { if (state.tab === 'fluxo') fluxoDraw?.(); }); }
  (() => {
    const kb = $('#kb'), sb = $('#ksb');
    kb.addEventListener('scroll', syncBar, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(syncBar).observe(kb);
    // arrastar a barra ou clicar no trilho
    sb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const th = sb.firstElementChild, tr = sb.getBoundingClientRect(), r = th.getBoundingClientRect();
      const ratio = (kb.scrollWidth - kb.clientWidth) / Math.max(1, tr.width - r.width);
      if (e.target !== th) kb.scrollLeft += (e.clientX < r.left ? -1 : 1) * kb.clientWidth * 0.8;
      const x0 = e.clientX, l0 = kb.scrollLeft;
      sb.setPointerCapture(e.pointerId); sb.classList.add('on');
      const mv = (ev) => { kb.scrollLeft = l0 + (ev.clientX - x0) * ratio; };
      const up = () => { sb.classList.remove('on'); sb.removeEventListener('pointermove', mv); sb.removeEventListener('pointerup', up); sb.removeEventListener('pointercancel', up); };
      sb.addEventListener('pointermove', mv); sb.addEventListener('pointerup', up); sb.addEventListener('pointercancel', up);
    });
  })();
  bindCommon();
  let tmr;
  $('#q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { state.fluxoQuery = e.target.value; draw(); }, 120); };
  $('#fc').onchange = (e) => { state.fluxoClient = e.target.value; draw(); };
  $('#kv').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; try { localStorage.setItem('elvt-kview', b.dataset.v); } catch { /* */ } draw(); };
  $('#kl').onclick = (e) => {
    const tg = e.target.closest('[data-tog]');
    if (tg) { const c = closedGroups(); c.has(tg.dataset.tog) ? c.delete(tg.dataset.tog) : c.add(tg.dataset.tog); try { localStorage.setItem('elvt-kclosed', JSON.stringify([...c])); } catch { /* */ } return draw(); }
    if (e.target.closest('[data-add]')) return newTaskSheet({}, () => viewFluxo());
    const r = e.target.closest('[data-id]'); if (r) taskSheet(items.find((t) => t.id === r.dataset.id), () => viewFluxo());
  };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { state.fluxoStage = b.dataset.k; draw(); } };
  $('#kb').onclick = (e) => {
    const mn = e.target.closest('[data-min]');
    if (mn) { e.stopPropagation(); toggleMinCol(mn.dataset.min); return draw(); }
    if (e.target.closest('.kcol.min') && !e.target.closest('[data-id]')) { toggleMinCol(e.target.closest('.kcol').dataset.k); return draw(); }
    if (e.target.closest('[data-add]')) return newTaskSheet({}, () => viewFluxo());
    if (dragJustEnded) return;
    const b = e.target.closest('[data-id]'); if (b) taskSheet(items.find((t) => t.id === b.dataset.id), () => viewFluxo());
  };
  $('#fx-new').onclick = () => newTaskSheet({}, () => viewFluxo());

  // ---- arrastar e soltar entre etapas ----
  const rootOf = (id) => { const t = items.find((x) => x.id === id); return t ? (t.root_id || t.id) : id; };
  const reorder = async (ids) => { try { await api.reorderBoard(ids.map(rootOf)); } catch (er) { toast(er.message); } };
  const moveTo = async (t, target, orderIds) => {
    if (!t) return;
    if (t.stage === target) {
      if (!orderIds) return;
      orderIds.forEach((id, i) => { const x = items.find((y) => y.id === id); if (x) x.board_pos = i + 1; });
      draw(); return reorder(orderIds);
    }
    const prodStage = (k) => ['a_fazer', 'em_producao'].includes(k);
    if (target === 'em_alteracao') return askChange(t);
    if (!(await confirmJump(t, target))) return;
    const prev = { stage: t.stage, stage_at: t.stage_at };
    Object.assign(t, { stage: target, stage_at: new Date().toISOString() });
    draw();
    try {
      if (prodStage(target) && prodStage(prev.stage)) await api.startTask(t.id, target === 'em_producao');
      else await api.review(t.id, 'mover', '', target);
      if (orderIds) await reorder(orderIds);
      toast(target === 'agendamento' && t.post_at ? 'Movido e agendado automaticamente.' : `Movido para ${STAGE[target]}.`);
      viewFluxo();
    }
    catch (er) { Object.assign(t, prev); draw(); toast(er.message); }
  };
  const askChange = (t) => openSheet(`
    <div class="sheet-head"><div><small class="muted">Mover para Em alteração</small><h2>${esc(t.title)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="field"><label for="dn">O que precisa mudar? <span class="red">*</span></label><textarea class="input" id="dn" placeholder="Descreva o ajuste para ${esc(firstName(person(t.assigned_to).name))}"></textarea></div>
    <div class="err" id="dn-err"></div>
    <div class="actions"><button class="btn btn-red" id="dn-ok">Enviar pedido de alteração ${I.arrow}</button></div>`,
  (root, close) => {
    $('#dn', root).focus();
    $('#dn-ok', root).onclick = (e) => {
      const note = $('#dn', root).value.trim();
      if (!note) return ($('#dn-err', root).textContent = 'Descreva o ajuste.');
      busy(e.currentTarget, async () => {
        try { await api.review(t.id, 'alterar', note); close(); toast(`Voltou para ${firstName(person(t.assigned_to).name)} com o pedido de ajuste.`); viewFluxo(); }
        catch (er) { $('#dn-err', root).textContent = er.message; }
      });
    };
  });
  // clicar no fundo do quadro, segurar e arrastar: movimenta a visão para os lados, para cima e para baixo (como no Trello)
  $('#kb').addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest('.kcard, button, a, input, select, textarea')) return;
    const kb = e.currentTarget;
    pan = { kb, x: e.clientX, y: e.clientY, left: kb.scrollLeft, top: document.scrollingElement.scrollTop, moved: false };
    kb.classList.add('panning');
  });
  if (!panGlobals) {
    panGlobals = true;
    window.addEventListener('pointermove', (e) => {
      if (!pan) return;
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 4) return;
      pan.moved = true; e.preventDefault();
      pan.kb.scrollLeft = pan.left - dx;
      document.scrollingElement.scrollTop = pan.top - dy;
    });
    const stop = () => { if (pan) { pan.kb.classList.remove('panning'); pan = null; } };
    window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
  }
  enableDrag($('.page', view()), (id, target, orderIds) => moveTo(items.find((t) => t.id === id), target, orderIds));
}

let pan = null, panGlobals = false, fluxoDraw = null, unreadHooked = false;

// etapas minimizadas do kanban (ficam salvas no navegador)
function minCols() { try { return new Set(JSON.parse(localStorage.getItem('elvt-kmin') || '[]')); } catch { return new Set(); } }
function toggleMinCol(k) {
  const m = minCols(); m.has(k) ? m.delete(k) : m.add(k);
  try { localStorage.setItem('elvt-kmin', JSON.stringify([...m])); } catch { /* */ }
}

// Arrastar com mouse (move 6px) ou com o dedo (segurar 300ms). Solta numa coluna (desktop) ou num botão de etapa (celular).
let dragJustEnded = false;
let s = null; // arraste em andamento: { card, x, y, timer, ghost, dragging, over }
let dropCb = null;
const targetAt = (x, y) => document.elementFromPoint(x, y)?.closest('.kcol[data-k], .chips [data-k]');
const start = () => {
  const r = s.card.getBoundingClientRect();
  s.dragging = true; s.t0 = Date.now(); s.dx = s.x - r.left; s.dy = s.y - r.top;
  s.ghost = s.card.cloneNode(true);
  s.ghost.className += ' drag-ghost'; s.ghost.style.width = r.width + 'px';
  document.body.appendChild(s.ghost);
  s.card.classList.add('drag-src'); document.body.classList.add('is-dragging');
  if (navigator.vibrate) navigator.vibrate(12);
  place(s.x, s.y);
};
let ph = null; // linha que mostra onde o cartão vai entrar
const place = (x, y) => {
  s.ghost.style.transform = `translate(${x - s.dx}px, ${y - s.dy}px) rotate(2.5deg)`;
  const t = targetAt(x, y);
  if (t !== s.over) { s.over?.classList.remove('drop-on'); t?.classList.add('drop-on'); s.over = t; }
  if (t && t.classList.contains('kcol') && !t.classList.contains('min')) {
    if (!ph) { ph = document.createElement('div'); ph.className = 'kdrop-ph'; ph.style.height = Math.min(s.card.offsetHeight, 120) + 'px'; }
    const cards = [...t.querySelectorAll('.kcard:not(.drag-src)')];
    const before = cards.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (ph.nextSibling !== before) t.insertBefore(ph, before); }
    else { const add = t.querySelector('.kadd'); const last = cards[cards.length - 1]; const ref = add || null; if (ph.parentNode !== t || (ref ? ph.nextSibling !== ref : ph !== t.lastElementChild)) { if (ref) t.insertBefore(ph, ref); else if (last) last.after(ph); else t.appendChild(ph); } }
    t.querySelector('.muted')?.classList.add('kph-hide');
  } else if (ph?.parentNode) { ph.parentNode.querySelector('.kph-hide')?.classList.remove('kph-hide'); ph.remove(); }
  // rolagem automática perto das bordas
  const sc = document.elementFromPoint(x, y)?.closest('.kanban, .chips');
  if (sc) { const r = sc.getBoundingClientRect(); if (x < r.left + 50) sc.scrollLeft -= 14; else if (x > r.right - 50) sc.scrollLeft += 14; }
  if (y < 70) window.scrollBy(0, -12); else if (y > window.innerHeight - 110) window.scrollBy(0, 12);
};
const end = (drop) => {
  if (!s) return;
  if (s.dragging && s.touch && Date.now() - s.t0 < 250) drop = false; // soltou logo depois de pegar: não move
  clearTimeout(s.timer);
  if (s.dragging) {
    const k = s.over?.dataset.k; const id = s.card.dataset.id;
    // nova ordem da coluna de destino: os cartões na tela, com o arrastado no lugar da linha
    let order = null;
    if (ph?.parentNode && s.over?.classList.contains('kcol')) {
      order = [...s.over.children].filter((el) => el === ph || (el.classList?.contains('kcard') && el.dataset.id !== id)).map((el) => (el === ph ? id : el.dataset.id));
    }
    if (ph?.parentNode) { ph.parentNode.querySelector('.kph-hide')?.classList.remove('kph-hide'); ph.remove(); }
    ph = null;
    s.ghost.remove(); s.card.classList.remove('drag-src'); s.over?.classList.remove('drop-on');
    document.body.classList.remove('is-dragging');
    dragJustEnded = true; setTimeout(() => (dragJustEnded = false), 60);
    if (drop && k && dropCb) dropCb(id, k, order);
  }
  s = null;
};

let dragGlobals = false;
function enableDrag(root, onDrop) {
  dropCb = onDrop;
  root.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.kcard'); if (!card || e.button > 0) return;
    s = { card, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' };
    if (s.touch) s.timer = setTimeout(() => s && start(), 500);
  });
  root.addEventListener('touchmove', (e) => { if (s?.dragging) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('.kcard')) e.preventDefault(); });
  if (dragGlobals) return;
  dragGlobals = true;
  window.addEventListener('pointermove', (e) => {
    if (!s) return;
    const moved = Math.hypot(e.clientX - s.x, e.clientY - s.y);
    if (!s.dragging) {
      if (s.touch) { if (moved > 10) end(false); return; } // o dedo rolou a tela: não é arrastar
      if (moved < 6) return;
      start();
    }
    e.preventDefault();
    place(e.clientX, e.clientY);
  }, { passive: false });
  window.addEventListener('pointerup', () => end(true));
  window.addEventListener('pointercancel', () => end(false));
}

// =====================================================================
// RANKING: corrida dos bichinhos
// =====================================================================
const RK_PERIODS = [['sempre', 'Desde o início'], ['mes', 'Este mês'], ['mes_ant', 'Mês passado'], ['30', 'Últimos 30 dias'], ['ano', 'Este ano'], ['custom', 'Personalizado']];
function rankRange(k) {
  const t = todayBR(), y = t.slice(0, 4), m = t.slice(0, 7);
  if (k === 'mes') return [`${m}-01`, t];
  if (k === 'mes_ant') { const d = new Date(`${m}-01T12:00:00Z`); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return [`${e.slice(0, 7)}-01`, e]; }
  if (k === '30') return [addDays(t, -29), t];
  if (k === 'ano') return [`${y}-01-01`, t];
  if (k === 'custom') return [state.rkFrom || addDays(t, -29), state.rkTo || t];
  return null;
}
export async function viewRanking() {
  state.people = await api.profiles();
  const per = state.rkPeriod || 'sempre';
  const range = rankRange(per);
  const admin = state.me.role === 'admin';
  const awards = await api.starAwards(range?.[0], range?.[1]).catch((e) => { toast(e.message); return []; });
  const counts = {}; awards.forEach((r) => { counts[r.user_id] = (counts[r.user_id] || 0) + r.stars; });
  const starsOf = (p) => (range ? Math.max(0, counts[p.id] || 0) : p.stars);
  const ppl = [...state.people].filter((p) => p.active !== false && !p.removed_at && p.role !== 'pendente')
    .map((p) => ({ ...p, stars: starsOf(p) })).sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name));
  const max = Math.max(1, ...ppl.map((p) => p.stars));
  const when = (iso) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(iso));
  view().innerHTML = `${topBar('Dias perfeitos e mérito viram estrelas', 'Ranking')}
    <div class="page">
      <div class="rk-filter rise">
        <div class="seg" id="rk-p">${RK_PERIODS.map(([k, l]) => `<button type="button" data-v="${k}" class="${per === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${per === 'custom' ? `<div class="row2" style="margin-top:8px"><div class="field" style="margin:0"><label for="rk-de">De</label><input class="input" type="date" id="rk-de" value="${range[0]}"></div><div class="field" style="margin:0"><label for="rk-ate">Até</label><input class="input" type="date" id="rk-ate" value="${range[1]}"></div></div>` : ''}
        ${range ? `<small class="muted">Estrelas ganhas de ${fmtShort(range[0])} a ${fmtShort(range[1])}</small>` : '<small class="muted">Total de estrelas acumuladas</small>'}
      </div>
      <section class="hero rise" style="--i:1;margin-top:10px">
        <div class="label"><b>Como ganhar</b></div>
        <p style="margin-top:8px;line-height:1.5">Envie <b>todas</b> as demandas do dia para a revisão dentro do prazo e ganhe <b style="color:var(--red)">1 estrela</b> automática. O <b>administrador</b> também dá estrelas por <b style="color:var(--red)">merecimento</b>. Quem tem mais estrelas corre na frente.</p>
        ${seta}
      </section>
      <section class="card race rise" style="--i:2" aria-label="Corrida do ranking">
        ${ppl.map((p, i) => {
          const left = 14 + (p.stars / max) * 70;
          return `<div class="lane ${i === 0 ? 'first' : ''}">
            <span class="pos">${i + 1}º</span><span class="finish"></span>
            <div class="runner" style="left:${left}%">
              <span class="bubble">${p.photo_url ? `<img src="${esc(p.photo_url)}" alt="">` : `<span class="ph">${initials(p.name)}</span>`}<b>${esc(firstName(p.name))}</b><em>${I.star}${p.stars}</em>${i === 0 ? `<span class="crown">${I.crown}</span>` : ''}</span>
              <span style="position:relative">${runnerSVG(p.avatar, 58)}<i class="dust"></i><i class="dust d2"></i></span>
            </div>
          </div>`;
        }).join('')}
      </section>
      <div class="section-title"><h2>Classificação</h2>${admin ? '<span>Toque em ⭐ para dar estrelas</span>' : ''}</div>
      <div class="list">${ppl.map((p, i) => `
        <div class="person card rise" style="--i:${i}">
          <span class="rank ${i < 3 ? 'podium' : ''}">${i + 1}</span>
          ${face(p, 44)}
          <span class="info"><b><span>${esc(p.name)}${p.id === state.me.id ? ' <small class="muted">(você)</small>' : ''}</span><span class="stars">${I.star}${p.stars}</span></b><small>${ROLES[p.role]} · ${avatarName(p.avatar)}</small></span>
          ${admin ? `<button class="btn btn-red btn-sm rk-give" data-give="${p.id}" aria-label="Dar estrelas para ${esc(p.name)}">${I.star}<span>Dar estrelas</span></button>` : ''}
        </div>`).join('')}</div>
      <div class="section-title"><h2>Últimas estrelas</h2></div>
      <div class="list rk-hist">${awards.slice(0, 20).map((a) => { const p = person(a.user_id); return `
        <div class="person card"><span class="rk-amt ${a.stars < 0 ? 'neg' : ''}">${a.stars > 0 ? '+' : ''}${a.stars}${I.star}</span>${face(p, 32)}
          <span class="info"><b><span>${esc(p.name)}</span><small class="muted">${when(a.created_at)}</small></b><small>${esc(a.reason || 'Por mérito')}${a.given_by && a.given_by !== a.user_id ? ` · por ${esc(firstName(person(a.given_by).name))}` : ''}</small></span></div>`; }).join('') || '<p class="muted" style="font-size:13px">Nenhuma estrela neste período.</p>'}</div>
    </div>`;
  bindCommon();
  $('#rk-p').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; state.rkPeriod = b.dataset.v; viewRanking(); };
  const de = $('#rk-de'), ate = $('#rk-ate');
  if (de) de.onchange = ate.onchange = () => { if (de.value && ate.value && de.value <= ate.value) { state.rkFrom = de.value; state.rkTo = ate.value; viewRanking(); } else toast('Confira as datas: o início precisa ser antes do fim.'); };
  view().querySelectorAll('[data-give]').forEach((b) => { b.onclick = () => giveStarsSheet(person(b.dataset.give)); });
}

// administrador dá (ou tira) estrelas, com motivo
function giveStarsSheet(p) {
  let n = 1, sign = 1;
  openSheet(`
    <div class="sheet-head"><div><small class="muted">Estrelas por mérito</small><h2>${esc(p.name)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="seg" id="gs-sign" style="margin-bottom:14px"><button type="button" data-s="1" class="on">Dar estrelas</button><button type="button" data-s="-1">Tirar estrelas</button></div>
    <div class="field"><label>Quantas?</label>
      <div class="gs-n"><button type="button" class="icon-btn" data-d="-1" aria-label="Menos">−</button><b id="gs-v">1</b><button type="button" class="icon-btn" data-d="1" aria-label="Mais">+</button>
      <span class="gs-q">${[1, 2, 3, 5, 10].map((k) => `<button type="button" class="tag" data-q="${k}">${k}</button>`).join('')}</span></div></div>
    <div class="field"><label for="gs-r">Motivo <small class="muted">(a pessoa vê)</small></label><textarea class="input" id="gs-r" maxlength="300" placeholder="Ex.: entregou o Reels antes do prazo e o cliente elogiou"></textarea></div>
    <div class="err" id="gs-err"></div>
    <div class="actions"><button class="btn btn-red" id="gs-ok">${I.star} <span id="gs-l">Dar 1 estrela</span></button></div>`,
  (root, close) => {
    const upd = () => {
      $('#gs-v', root).textContent = n;
      $('#gs-l', root).textContent = `${sign > 0 ? 'Dar' : 'Tirar'} ${n} estrela${n > 1 ? 's' : ''}`;
    };
    $('#gs-sign', root).onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; sign = Number(b.dataset.s); root.querySelectorAll('#gs-sign button').forEach((x) => x.classList.toggle('on', x === b)); upd(); };
    root.querySelector('.gs-n').onclick = (e) => {
      const d = e.target.closest('[data-d]'), q = e.target.closest('[data-q]');
      if (d) n = Math.min(100, Math.max(1, n + Number(d.dataset.d)));
      if (q) n = Number(q.dataset.q);
      upd();
    };
    $('#gs-ok', root).onclick = (e) => busy(e.currentTarget, async () => {
      try {
        await api.giveStars(p.id, sign * n, $('#gs-r', root).value.trim());
        close(); toast(sign > 0 ? `${firstName(p.name)} ganhou ${n} estrela${n > 1 ? 's' : ''}! ⭐` : 'Estrelas ajustadas.');
        if (p.id === state.me.id) state.me = await api.me();
        viewRanking();
      } catch (er) { $('#gs-err', root).textContent = er.message; }
    });
  });
}

// =====================================================================
// CHAT DA EQUIPE
// =====================================================================
let unsubChat = null;
export async function viewChat() {
  if (unsubChat) { unsubChat(); unsubChat = null; }
  view().innerHTML = `<div class="chat">
    <div class="chat-head">
      <div class="faces">${state.people.slice(0, 5).map((p) => face(p, 32)).join('')}</div>
      <div style="flex:1;line-height:1.2"><b style="font-size:18px">Chat da equipe</b><small class="muted" style="display:block">${state.people.length} pessoas</small></div>
    </div>
    <div class="msgs" id="msgs" aria-live="polite"></div>
    <div class="chat-prev" id="cprev"></div>
    <form class="chat-form ${feature('chat_midia') ? '' : 'no-att'}" id="cf">
      ${feature('chat_midia') ? `<label class="icon-btn chat-att" title="Enviar foto ou vídeo" aria-label="Enviar foto ou vídeo">${I.clip}<input type="file" id="cfile" accept="image/*,video/*" multiple hidden></label>` : ''}
      <label class="sr" for="cm">Mensagem</label>
      <textarea class="input" id="cm" rows="1" maxlength="2000" placeholder="Escreva para o time…" style="min-height:50px;height:50px;resize:none;padding-top:14px"></textarea>
      <button class="btn btn-red" aria-label="Enviar">${I.send}</button>
    </form>
  </div>`;
  const box = $('#msgs');
  let msgs = [];
  const draw = () => {
    let lastDay = '', prev = null;
    box.innerHTML = msgs.length ? msgs.map((m) => {
      const p = person(m.user_id);
      const mine = m.user_id === state.me.id;
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(m.created_at));
      const sep = d !== lastDay ? `<span class="day-sep">${fmtDay(d)}</span>` : '';
      const same = !sep && prev && prev.user_id === m.user_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60e3;
      lastDay = d; prev = m;
      const url = m.media_path ? api.mediaUrl(m.media_path) : '';
      const media = !url ? '' : m.media_kind === 'video'
        ? `<video class="msg-media" src="${esc(url)}" controls playsinline preload="metadata"></video>`
        : `<a href="${esc(url)}" target="_blank" rel="noopener"><img class="msg-media" src="${esc(url)}" alt="Foto enviada por ${esc(firstName(p.name))}" loading="lazy"></a>`;
      return `${sep}<div class="msg ${mine ? 'mine' : ''} ${same ? 'cont' : ''}">
        ${same ? '' : `<div class="who-m">${face(p, 22)}<b>${mine ? 'Você' : esc(p.name)}</b><span>${hhmm(m.created_at)}</span></div>`}
        ${media}${m.body ? `<div class="bubble-m">${rich(m.body)}</div>` : ''}</div>`;
    }).join('') : emptyBox('Nenhuma mensagem ainda.<br>Dê um oi para o time!');
    box.scrollTop = box.scrollHeight;
  };
  const load = async () => { try { msgs = await api.messages(); draw(); } catch (e) { toast(e.message); } };
  await load();
  unsubChat = api.subscribeMessages(() => load());
  const poll = setInterval(() => { if (state.tab !== 'chat') { clearInterval(poll); if (unsubChat) { unsubChat(); unsubChat = null; } return; } load(); }, 15000);
  const ta = $('#cm');
  fmtBar(ta, $('#cf'));
  let files = [];
  const MAX = 50 * 1024 * 1024;
  const drawPrev = () => {
    $('#cprev').innerHTML = files.map((f, i) => `<span class="cp">${f.type.startsWith('video/') ? `<video src="${f._u}" muted></video>` : `<img src="${f._u}" alt="">`}<button type="button" data-rm="${i}" aria-label="Remover">${I.x}</button></span>`).join('');
  };
  if ($('#cfile')) $('#cfile').onchange = (e) => {
    [...e.target.files].forEach((f) => {
      if (!/^(image|video)\//.test(f.type)) return toast('Envie só fotos ou vídeos.');
      if (f.size > MAX) return toast(`${f.name}: máximo de 50 MB por arquivo.`);
      f._u = URL.createObjectURL(f); files.push(f);
    });
    e.target.value = ''; drawPrev();
  };
  $('#cprev').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; files.splice(Number(b.dataset.rm), 1); drawPrev(); };
  let sending = false;
  const send = async () => {
    const body = ta.value.trim(); if ((!body && !files.length) || sending) return;
    sending = true; const btn = $('#cf .btn'); btn.classList.add('loading');
    const queue = files; files = []; drawPrev(); ta.value = '';
    try {
      if (!queue.length) await api.sendMessage(body);
      for (let i = 0; i < queue.length; i++) await api.sendMessage(i === queue.length - 1 ? body : '', queue[i]);
      await load();
    } catch (e) { toast(e.message); ta.value = body; files = queue; drawPrev(); }
    sending = false; btn.classList.remove('loading');
  };
  $('#cf').onsubmit = (e) => { e.preventDefault(); send(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
}

// =====================================================================
// ENERGIA DO TIME (respostas ao Jeremias) — admin e gestora
// =====================================================================
export async function viewEnergia() {
  const since = new Date(Date.now() - 7 * 86400e3).toISOString();
  const all = await api.pulses(since);
  const today = todayBR();
  const dayOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ts));
  const todays = all.filter((p) => dayOf(p.created_at) === today);
  const ok = todays.filter((p) => p.answer === 'ok').length;
  const slow = todays.length - ok;
  const energy = todays.length ? Math.round((ok / todays.length) * 100) : 0;
  const latest = new Map();
  todays.forEach((p) => latest.set(p.user_id, p));
  const team = state.people.filter((p) => !['admin', 'gestora'].includes(p.role));
  const days = [...Array(7)].map((_, i) => {
    const d = addDays(today, i - 6);
    const l = all.filter((p) => dayOf(p.created_at) === d);
    return { label: WD[dObj(d).getUTCDay()].slice(0, 3), full: fmtDay(d), total: l.length, done: l.filter((p) => p.answer === 'ok').length, cur: d === today };
  });
  const bars = weekBars(days);
  view().innerHTML = `${topBar('Respostas ao Jeremias', 'Energia do time')}
    <div class="page">
      <div class="dash" style="margin-top:10px">
        <div class="col-a">
          <section class="card glow chart-card rise" style="--i:1;padding:20px">
            <h3>Hoje <small>${todays.length} resposta${todays.length === 1 ? '' : 's'}</small></h3>
            <div style="display:flex;align-items:flex-end;gap:10px;margin-top:10px"><b style="font-size:52px;font-weight:500;line-height:1;letter-spacing:-2px"><span data-count="${energy}">0</span>%</b><span class="muted" style="padding-bottom:8px">de energia</span></div>
            <div class="meter"><span class="ok" style="width:${todays.length ? (ok / todays.length) * 100 : 0}%"></span><span class="slow" style="width:${todays.length ? (slow / todays.length) * 100 : 0}%"></span></div>
            <div class="legend" style="color:var(--muted)"><span><i style="background:var(--white)"></i>Tudo certo ${ok}</span><span><i style="background:var(--tex)"></i>Devagar hoje ${slow}</span></div>
          </section>
          <section class="card chart-card rise" style="--i:2;margin-top:12px"><h3>Últimos 7 dias <small>respostas "Tudo certo!"</small></h3>${bars.html}</section>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Como cada um está</h2><span>última resposta de hoje</span></div>
          <div class="list">${team.map((p, i) => {
            const r = latest.get(p.id);
            return `<div class="pulse-row card rise" style="--i:${i}">${face(p, 40)}
              <div style="min-width:0"><b style="font-weight:500">${esc(p.name)}</b><div class="time">${r ? `${hhmm(r.created_at)} · ${ago(r.created_at)}` : 'Ainda não respondeu hoje'}</div></div>
              <span class="ans">${r ? (r.answer === 'ok' ? `<span class="tag solid">${I.check} Tudo certo</span>` : `<span class="tag late">${TURTLE_SVG} Devagar</span>`) : '<span class="tag">—</span>'}</span>
            </div>`;
          }).join('') || emptyBox('Sem pessoas para acompanhar.')}</div>
        </div>
      </div>
    </div>`;
  bars.bind(view());
  bindCommon();
}

// =====================================================================
// EQUIPE + CLIENTES (admin e gestora)
// =====================================================================
export async function viewEquipe(tab = 'pessoas') {
  const [all, clients, plans] = await Promise.all([api.allProfiles(), api.clients(), state.me.role === 'admin' ? api.plans().catch(() => []) : Promise.resolve([])]);
  const plansBy = Object.fromEntries(plans.map((p) => [p.client_id, p]));
  state.people = all.filter((p) => p.role !== 'pendente' && p.active !== false);
  state.clients = clients;
  const pend = all.filter((p) => p.role === 'pendente');
  view().innerHTML = `${topBar(`${state.people.length} pessoas ativas · ${clients.filter((c) => c.active).length} clientes`, 'Equipe', `<button class="icon-btn" id="add" aria-label="Adicionar">${I.plus}</button>`)}
    <div class="page">
      <div class="tabs rise" id="eq-tabs"><button data-t="pessoas">Pessoas</button><button data-t="clientes">Clientes</button></div>
      <div id="eq-body"></div>
    </div>`;
  const body = $('#eq-body');
  const memberRow = (p, i) => `
    <button class="person card rise" style="--i:${i};${p.active === false ? 'opacity:.45' : ''}" data-m="${p.id}">
      ${face(p, 44)}
      <span class="info"><b><span>${esc(p.name || p.email)}</span><span class="stars">${I.star}${p.stars}</span></b>
      <small>${ROLES[p.role] || p.role}${p.active === false ? ' · desativado' : ''}${p.email ? ` · ${esc(p.email)}` : ''}</small></span>
    </button>`;
  const show = (t) => {
    tab = t;
    $('#eq-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'pessoas') {
      body.innerHTML = `${pend.length ? `<div class="section-title"><h2>Aguardando cargo</h2><span>${pend.length}</span></div><div class="list">${pend.map(memberRow).join('')}</div>` : ''}
        <div class="section-title"><h2>Pessoas</h2></div>
        <div class="list grid-2">${all.filter((p) => p.role !== 'pendente').map(memberRow).join('')}</div>
        <div class="actions" style="margin-top:16px;display:grid"><button class="btn btn-red" id="add2">${I.plus} Adicionar pessoa</button></div>`;
    } else {
      body.innerHTML = `<div class="section-title"><h2>Clientes</h2><span>aparecem na criação de tarefas</span></div>
        <form id="cl-form" style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:12px">
          <input class="input" name="name" placeholder="Nome do novo cliente" required maxlength="80">
          <button class="btn btn-red" style="width:auto">${I.plus} Adicionar</button>
        </form>
        <div class="list grid-2">${clients.map((c, i) => clientRow(c, i, plansBy[c.id])).join('') || emptyBox('Nenhum cliente ainda.')}</div>`;
      // clientes com foto e sem cor definida: calcula a cor da foto uma vez
      clients.filter((c) => c.logo_url && !c.color).forEach(async (c) => {
        const col = await dominantColor(c.logo_url);
        if (col) { c.color = col; api.updateClient(c.id, { color: col }).catch(() => {}); }
      });
      $('#cl-form').onsubmit = async (e) => {
        e.preventDefault();
        const name = e.target.name.value.trim(); if (!name) return;
        try { await api.createClient(name); toast(`${name} adicionado.`); viewEquipe('clientes'); } catch (er) { toast(er.message); }
      };
    }
    const a2 = $('#add2'); if (a2) a2.onclick = () => memberSheet();
  };
  $('#eq-tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.t); };
  $('#add').onclick = () => (tab === 'clientes' ? $('#cl-form input')?.focus() : memberSheet());
  body.onclick = async (e) => {
    const m = e.target.closest('[data-m]'); if (m) return memberSheet(all.find((p) => p.id === m.dataset.m));
    const ed = e.target.closest('[data-edit]');
    if (ed) return clientSheet(clients.find((x) => x.id === ed.dataset.edit), () => viewEquipe('clientes'), (cl) => igSheet(cl, clients));
  };
  show(tab);
  bindCommon();
}

// Vincular a conta do Instagram que o CRM usa para publicar
function igSheet(cl, clients) {
  openSheet(`
    <div class="sheet-head"><div><small class="muted">Instagram do cliente</small><h2>${esc(cl.name)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    ${cl.ig_user_id || cl.fb_page_id || cl.ad_account_id ? `<div class="pub card glow"><div class="pub-h"><b>${I.check} Vinculado</b></div>
      ${cl.ig_user_id ? `<p style="margin-top:8px">Instagram: @${esc(cl.ig_username || '')} <small class="muted">(publicação e relatórios)</small></p>` : ''}
      ${cl.fb_page_id ? `<p style="margin-top:4px">Facebook: ${esc(cl.fb_page_name || cl.fb_page_id)} <small class="muted">(relatórios)</small></p>` : ''}
      ${cl.ad_account_id ? `<p style="margin-top:4px">Anúncios: ${esc(cl.ad_account_name || cl.ad_account_id)} <small class="muted">(tráfego pago)</small></p>` : ''}</div>` : ''}
    <p class="muted" style="font-size:13px;line-height:1.5;margin-bottom:12px">Escolha a conta do cliente. Ela é usada para publicar no Instagram e para os relatórios de Instagram e Facebook. A lista mostra o que foi liberado para o usuário do sistema "CRM Elevate" no Gerenciador de Negócios.</p>
    <button class="btn btn-white" id="ig-load">${I.insta} Buscar contas liberadas</button>
    <div class="list" id="ig-list" style="margin-top:12px"></div>
    <div class="list" id="ad-list"></div>
    <details style="margin-top:16px"><summary class="muted" style="font-size:13px;cursor:pointer">Preencher manualmente</summary>
      <div class="field" style="margin-top:10px"><label for="ig-id">ID da conta do Instagram</label><input class="input" id="ig-id" inputmode="numeric" value="${esc(cl.ig_user_id || '')}"></div>
      <div class="field"><label for="ig-user">@ da conta</label><input class="input" id="ig-user" value="${esc(cl.ig_username || cl.instagram || '')}"></div>
      <button class="btn btn-ghost" id="ig-save">Salvar</button>
    </details>
    <div class="err" id="ig-err" style="margin-top:10px"></div>
    ${cl.ig_user_id || cl.fb_page_id ? `<div class="actions"><button class="btn btn-ghost" id="ig-unlink" style="color:var(--red-hi)">Desvincular</button></div>` : ''}`,
  (root, close) => {
    const link = async (id, username, pageId, pageName) => {
      const clean = (username || '').replace(/^@+/, '').trim();
      const other = id && clients.find((x) => x.ig_user_id === id && x.id !== cl.id);
      if (other && !confirm(`Esta conta já está vinculada a ${other.name}. Vincular também a ${cl.name}?`)) return;
      const patch = { ig_user_id: id || null, ig_username: clean || null, instagram: clean || cl.instagram || null };
      if (pageId !== undefined) { patch.fb_page_id = pageId || null; patch.fb_page_name = pageName || null; }
      if (!id && !pageId && pageId !== undefined) { patch.ad_account_id = null; patch.ad_account_name = null; }
      await api.updateClient(cl.id, patch);
      close();
      toast(id ? `${cl.name} vinculado a @${clean}${pageName ? ' e à página ' + pageName : ''}.` : pageId ? `${cl.name} vinculado à página ${pageName}.` : 'Desvinculado.');
      viewEquipe('clientes');
    };
    $('#ig-load', root).onclick = (e) => busy(e.currentTarget, async () => {
      $('#ig-err', root).textContent = '';
      try {
        const { accounts: accs, adaccounts, adsError, oldVersion } = await api.igAccounts();
        $('#ad-list', root).innerHTML = adaccounts.length ? `<div class="section-title" style="margin-top:18px"><h2>Conta de anúncios</h2><span>tráfego pago no relatório</span></div>` + adaccounts.map((a) => `
          <button class="person card" data-ad="${esc(a.id)}" data-adname="${esc(a.name)}">
            <span class="client-logo" style="width:40px;height:40px">${I.chart}</span>
            <span class="info"><b>${esc(a.name)}</b><small>${esc(a.id)}${a.currency ? ' · ' + esc(a.currency) : ''}</small></span>${cl.ad_account_id === a.id ? `<span class="tag solid">${I.check}</span>` : ''}
          </button>`).join('') : `<div class="pub card" style="margin-top:14px"><div class="pub-h"><b>${I.info} Nenhuma conta de anúncios encontrada</b></div>
            <p class="muted" style="font-size:13px;margin-top:8px;line-height:1.5">${oldVersion
              ? 'A função "ig-accounts" no Supabase ainda está na versão antiga. Atualize o código dela (aba Code → colar → Deploy).'
              : 'Confira se a conta de anúncios foi atribuída ao usuário do sistema "CRM Elevate" e se o token tem a permissão ads_read.'}</p>
            ${adsError ? `<p class="just" style="margin-top:10px;font-size:12px;line-height:1.45;word-break:break-word">Resposta da Meta: ${esc(adsError)}</p>` : ''}</div>`;
        $('#ig-list', root).innerHTML = accs.length ? accs.map((a) => `
          <button class="person card" data-acc="${esc(a.id)}" data-user="${esc(a.username)}" data-page="${esc(a.page_id || '')}" data-pname="${esc(a.page || '')}">
            ${a.picture ? `<img src="${esc(a.picture)}" width="40" height="40" alt="" style="object-fit:cover">` : `<span class="client-logo" style="width:40px;height:40px">${I.insta}</span>`}
            <span class="info"><b>${a.username ? '@' + esc(a.username) : esc(a.page)}</b><small>${a.username ? (a.page ? 'Página: ' + esc(a.page) : 'Sem página do Facebook') : 'Só página do Facebook (sem Instagram ligado)'}</small></span>${(a.id && cl.ig_user_id === a.id) || (!a.id && cl.fb_page_id === a.page_id) ? `<span class="tag solid">${I.check}</span>` : ''}
          </button>`).join('') : '<p class="muted" style="font-size:13px">Nenhuma conta liberada ainda. Confira se a conta foi atribuída ao usuário do sistema CRM Elevate.</p>';
      } catch (er) { $('#ig-err', root).textContent = er.message; }
    });
    $('#ig-list', root).onclick = (e) => { const b = e.target.closest('[data-acc]'); if (b) link(b.dataset.acc, b.dataset.user, b.dataset.page, b.dataset.pname).catch((er) => ($('#ig-err', root).textContent = er.message)); };
    $('#ad-list', root).onclick = async (e) => {
      const b = e.target.closest('[data-ad]'); if (!b) return;
      try {
        await api.updateClient(cl.id, { ad_account_id: b.dataset.ad, ad_account_name: b.dataset.adname });
        close(); toast(`${cl.name}: conta de anúncios vinculada.`); viewEquipe('clientes');
      } catch (er) { $('#ig-err', root).textContent = er.message; }
    };
    $('#ig-save', root).onclick = () => {
      const id = $('#ig-id', root).value.trim();
      if (id && !/^\d{5,}$/.test(id)) return ($('#ig-err', root).textContent = 'O ID é só números (ex.: 17841400000000000).');
      link(id, $('#ig-user', root).value).catch((er) => ($('#ig-err', root).textContent = er.message));
    };
    const un = $('#ig-unlink', root); if (un) un.onclick = () => link('', '', '', '').catch((er) => ($('#ig-err', root).textContent = er.message));
  });
}

export function memberSheet(p, after = () => viewEquipe()) {
  const editing = !!(p && p.id);
  const roleOpts = Object.entries(ROLES).filter(([k]) => k !== 'pendente')
    .map(([k, v]) => `<option value="${k}" ${p && p.role === k ? 'selected' : ''}>${v}</option>`).join('');
  openSheet(`
    <div class="sheet-head"><h2>${editing ? 'Editar pessoa' : 'Nova pessoa'}</h2><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <form id="mf">
      <div class="field"><label for="mf-n">Nome</label><input class="input" id="mf-n" name="name" required value="${esc(p?.name || '')}"></div>
      ${editing ? `<p class="muted" style="margin:-4px 0 14px;font-size:13px">${esc(p.email || '')}</p>
      ${p.id !== state.me.id ? `<div class="mf-acc"><b>Acesso</b><small id="mf-st">Verificando o e-mail…</small>
        <div class="mf-acc-b"><button class="btn btn-ghost btn-sm" type="button" id="mf-resend">Reenviar e-mail de confirmação</button><button class="btn btn-ghost btn-sm" type="button" id="mf-confirm">Confirmar agora</button>${state.me.role === 'admin' ? '<button class="btn btn-ghost btn-sm" type="button" id="mf-pass">Definir nova senha</button>' : ''}</div></div>` : ''}` : `
      <div class="field"><label for="mf-e">E-mail de acesso</label><input class="input" id="mf-e" name="email" type="email" required autocomplete="off"></div>
      <div class="field"><label for="mf-s">Senha inicial</label><input class="input" id="mf-s" name="password" type="text" minlength="6" required autocomplete="off" placeholder="mínimo 6 caracteres"></div>`}
      <div class="field"><label for="mf-r">Cargo</label><select class="input" id="mf-r" name="role" required>${p?.role === 'pendente' || !p ? '<option value="" disabled selected>Escolha…</option>' : ''}${roleOpts}</select></div>
      <div class="err" id="mf-err"></div>
      <div class="actions">
        <button class="btn btn-red" type="submit">${editing ? 'Salvar' : 'Cadastrar'} ${I.arrow}</button>
        ${editing && p.id !== state.me.id ? `<button class="btn btn-ghost" type="button" id="mf-toggle">${p.active === false ? 'Reativar acesso' : 'Desativar acesso'}</button>
          <button class="btn btn-ghost" type="button" id="mf-remove" style="color:var(--red-hi)">Remover da equipe</button>` : ''}
      </div>
    </form>`,
  (root, close) => {
    $('#mf', root).onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      busy(e.submitter || e.target.querySelector('[type=submit]'), async () => {
        try {
          if (editing) await api.setMember(p.id, f.name.trim(), f.role);
          else await api.createMember({ name: f.name.trim(), email: f.email.trim(), password: f.password, role: f.role });
          close(); toast(editing ? 'Pessoa atualizada.' : `${firstName(f.name)} cadastrado(a). Já pode entrar com o e-mail e a senha inicial.`); after();
        } catch (er) { $('#mf-err', root).textContent = er.message; }
      });
    };
    if (editing && p.id !== state.me.id) {
      const st = $('#mf-st', root);
      api.team({ action: 'status' }).then((r) => {
        const u = r?.users?.[p.id];
        st.textContent = !u ? 'Não foi possível ver a situação do e-mail.' : u.confirmed ? `E-mail confirmado${u.last_sign_in_at ? ' · último acesso ' + new Date(u.last_sign_in_at).toLocaleDateString('pt-BR') : ' · ainda não entrou no CRM'}.` : 'E-mail ainda NÃO confirmado: a pessoa não consegue entrar.';
        if (u?.confirmed) { $('#mf-resend', root).hidden = true; $('#mf-confirm', root).hidden = true; }
      }).catch((er) => { st.textContent = er.missing ? 'Publique a função "equipe" no Supabase para ver e confirmar o e-mail daqui.' : er.message; });
      $('#mf-resend', root).onclick = (ev) => busy(ev.currentTarget, async () => {
        try { const r = await api.team({ action: 'resend', id: p.id }); toast(r.already ? 'Esse e-mail já está confirmado.' : `E-mail de confirmação reenviado para ${r.email}.`); }
        catch (er) { if (er.missing && p.email) { try { await api.resendConfirmation(p.email); toast(`E-mail reenviado para ${p.email}.`); } catch (e2) { toast(e2.message); } } else toast(er.message); }
      });
      $('#mf-confirm', root).onclick = (ev) => busy(ev.currentTarget, async () => {
        try { await api.team({ action: 'confirm', id: p.id }); st.textContent = 'E-mail confirmado. A pessoa já pode entrar com a senha dela.'; toast('Acesso confirmado!'); }
        catch (er) { toast(er.message); }
      });
      const pw = $('#mf-pass', root);
      if (pw) pw.onclick = (ev) => {
        const np = prompt(`Nova senha para ${p.name} (mínimo 6 caracteres):`);
        if (!np) return;
        busy(ev.currentTarget, async () => { try { await api.team({ action: 'password', id: p.id, password: np }); toast('Senha definida. Passe a senha nova para a pessoa.'); } catch (er) { toast(er.message); } });
      };
    }
    const rm = $('#mf-remove', root);
    if (rm) rm.onclick = async () => {
      if (!confirm(`Remover ${p.name} da equipe? Ela perde o acesso, mas tarefas, estrelas e histórico continuam registrados.`)) return;
      try { await api.removeMember(p.id); close(); toast(`${firstName(p.name)} removido(a) da equipe.`); after(); } catch (er) { $('#mf-err', root).textContent = er.message; }
    };
    const tg = $('#mf-toggle', root);
    if (tg) tg.onclick = async () => {
      try { await api.updateProfile(p.id, { active: p.active === false }); close(); toast('Acesso atualizado.'); after(); }
      catch (er) { $('#mf-err', root).textContent = er.message; }
    };
  });
}

// =====================================================================
// PERFIL
// =====================================================================
export async function viewPerfil() {
  const since = addDays(todayBR(), -29);
  const month = await api.tasks({ from: since, to: todayBR(), userId: state.me.id });
  const s = summary(month);
  const me = state.me;
  view().innerHTML = `
    <div class="page" style="max-width:760px;margin:0 auto">
      <div class="profile-head rise">
        <label class="av-wrap" style="cursor:pointer" title="Trocar foto">
          <span class="av-frame">${face(me, 104)}</span>
          <span class="cam">${I.camera}</span>
          <input type="file" accept="image/*" id="ph-in" class="sr">
        </label>
        <h1>${esc(me.name)}</h1><small>${ROLES[me.role]}</small>
      </div>
      <div class="stats3 card rise" style="--i:1">
        <div><b>${I.star}<span data-count="${me.stars}">0</span></b><small>Estrelas</small></div>
        <div><b data-count="${s.finalizada}">0</b><small>Entregues 30d</small></div>
        <div><b class="${s.late ? 'red' : ''}" data-count="${s.late}">0</b><small>Atrasos 30d</small></div>
      </div>
      <div id="push-slot" style="margin-top:12px"></div>
      <section class="card push-card rise" style="margin-top:12px"><h3>🔒 Senha</h3><p class="muted">Troque a senha que você usa para entrar no CRM.</p>
        <div class="push-acts"><button class="btn btn-white btn-sm" id="pw-change">Alterar senha</button></div></section>
      <div class="section-title"><h2>Foto de perfil</h2><span>da galeria ou da câmera</span></div>
      <div class="photo-row card rise" style="--i:2">
        ${me.photo_url ? `<img src="${esc(me.photo_url)}" alt="Sua foto">` : `<span class="ph">${I.camera}</span>`}
        <div class="acts">
          <label class="btn btn-white btn-sm" style="width:100%;cursor:pointer">${I.image} ${me.photo_url ? 'Trocar foto' : 'Escolher foto'}<input type="file" accept="image/*" id="ph-in2" class="sr"></label>
          ${me.photo_url ? `<button class="btn btn-ghost btn-sm" id="ph-del" style="width:100%">Usar só o bichinho</button>` : ''}
        </div>
      </div>
      <div class="section-title"><h2>Seu bichinho</h2><span>${avatarName(me.avatar)} · corre no ranking</span></div>
      <div class="av-grid" id="avg">${AVATARS.map((k, i) => `<button class="rise ${k === me.avatar ? 'on' : ''}" style="--i:${i}" data-a="${k}">${avatarSVG(k, 64)}${avatarName(k)}</button>`).join('')}</div>
      <div class="section-title"><h2>Seu nome</h2></div>
      <form id="nf" style="display:grid;grid-template-columns:1fr auto;gap:8px">
        <input class="input" name="name" value="${esc(me.name)}" required aria-label="Seu nome">
        <button class="btn btn-white" style="width:auto">Salvar</button>
      </form>
      <div class="menu-list" style="margin-top:26px">
        <button class="card" id="out">${I.out}<span>Sair</span></button>
      </div>
    </div>`;
  $('#pw-change').onclick = () => openSheet(`
    <div class="sheet-head"><h2>Alterar senha</h2><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <form id="pw-f" novalidate>
      <div class="field"><label for="pw0">Senha atual</label><input class="input" id="pw0" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw1">Senha nova</label><input class="input" id="pw1" type="password" autocomplete="new-password" required><small class="muted">Pelo menos 8 caracteres, com letras e números.</small></div>
      <div class="field"><label for="pw2">Repita a senha nova</label><input class="input" id="pw2" type="password" autocomplete="new-password" required></div>
      <div class="err" id="pw-err"></div>
      <div class="actions"><button class="btn btn-red" type="submit">Salvar senha nova ${I.arrow}</button></div>
    </form>`, (root, close) => {
    $('#pw-f', root).onsubmit = (e) => {
      e.preventDefault();
      const cur = $('#pw0', root).value, a = $('#pw1', root).value, b = $('#pw2', root).value;
      const bad = !cur ? 'Digite a senha atual.' : a.length < 8 ? 'A senha nova precisa ter pelo menos 8 caracteres.' : (!/[A-Za-z]/.test(a) || !/\d/.test(a)) ? 'Use letras e números na senha nova.' : a !== b ? 'As duas senhas novas não são iguais.' : a === cur ? 'A senha nova precisa ser diferente da atual.' : '';
      if (bad) return ($('#pw-err', root).textContent = bad);
      busy(e.submitter || e.target.querySelector('[type=submit]'), async () => {
        try { await api.checkPassword(cur); await api.updatePassword(a); close(); toast('Senha alterada!'); }
        catch (er) { $('#pw-err', root).textContent = er.message; }
      });
    };
  });
  const fillPush = async () => { const el = $('#push-slot'); if (!el) return; el.innerHTML = await pushCard(); bindPushCard(el, fillPush); };
  fillPush();
  const upload = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    toast('Enviando foto…');
    try { state.me = await api.uploadPhoto(file); syncMe(); toast('Foto atualizada!'); viewPerfil(); } catch (er) { toast(er.message); }
  };
  $('#ph-in').onchange = upload; $('#ph-in2').onchange = upload;
  const del = $('#ph-del'); if (del) del.onclick = async () => { if (!confirm('Remover sua foto de perfil?')) return; state.me = await api.removePhoto(); syncMe(); viewPerfil(); };
  $('#avg').onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    state.me = await api.updateProfile(state.me.id, { avatar: b.dataset.a });
    syncMe(); toast(`Agora você é ${avatarName(state.me.avatar).toLowerCase()}!`); viewPerfil();
  };
  $('#nf').onsubmit = async (e) => {
    e.preventDefault();
    state.me = await api.updateProfile(state.me.id, { name: e.target.name.value.trim() });
    syncMe(); toast('Nome atualizado.'); viewPerfil();
  };
  $('#out').onclick = () => api.signOut();
  countUp(view());
}
function syncMe() {
  const i = state.people.findIndex((p) => p.id === state.me.id);
  if (i >= 0) state.people[i] = { ...state.people[i], ...state.me };
  const side = document.querySelector('.appbar .acct');
  if (side) side.querySelector('.av-slot').innerHTML = face(state.me, 36);
}

// =====================================================================
// MAIS (menu do celular)
// =====================================================================
export function viewMais(groups) {
  let i = 0;
  view().innerHTML = `${topBar('Tudo do CRM', 'Menu')}
    <div class="page">
      ${groups.map(([l, it]) => `${l ? `<div class="menu-group">${l}</div>` : ''}<div class="menu-list">
        ${it.map(([k, lb, ic]) => `<button class="card rise" style="--i:${i++}" data-go="${k}">${ic}<span>${lb}</span>${I.arrow}</button>`).join('')}</div>`).join('')}
      <div class="menu-group">Aparência</div>
      <div class="menu-list"><button class="card rise" id="theme2">${theme.get() === 'light' ? I.moon : I.sun}<span>${theme.get() === 'light' ? 'Tema escuro' : 'Tema claro'}</span></button>
      <button class="card rise" id="out2">${I.out}<span>Sair</span></button></div>
    </div>`;
  bindCommon();
  $('#theme2').onclick = () => { theme.toggle(); viewMais(groups); };
  $('#out2').onclick = () => api.signOut();
}

// =====================================================================
// RELATÓRIOS (Instagram e Facebook) — admin, gestora e social media
// =====================================================================

const isoToday = () => todayBR();
const monthRange = (offset) => {
  const [y, m] = isoToday().split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  const since = d.toISOString().slice(0, 10);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return [since, end > isoToday() ? isoToday() : end];
};
const QUICK = [
  ['Mês passado', () => monthRange(-1)],
  ['Este mês', () => monthRange(0)],
  ['Últimos 30 dias', () => [addDays(isoToday(), -30), addDays(isoToday(), -1)]],
  ['Últimos 7 dias', () => [addDays(isoToday(), -7), addDays(isoToday(), -1)]]
];

export async function viewRelatorios() {
  if (state.relClient) return viewRelCliente(state.relClient);
  const [clients, last] = await Promise.all([api.clients(), api.lastReports().catch(() => [])]);
  state.clients = clients;
  const active = clients.filter((c) => c.active);
  const lastBy = {};
  last.forEach((r) => { if (!lastBy[r.client_id]) lastBy[r.client_id] = r; });
  view().innerHTML = `${topBar('Instagram e Facebook', 'Relatórios', '')}
    <div class="page">
      <p class="muted rise" style="font-size:13px;line-height:1.5;margin:6px 0 14px">Todo dia 1 o CRM gera sozinho o relatório do mês anterior de cada cliente vinculado. Você também pode gerar por datas.</p>
      <div class="rep-clients">${active.map((c, i) => {
        const linked = c.ig_user_id || c.fb_page_id || c.ad_account_id;
        const r = lastBy[c.id];
        return `<button class="rep-item card rise" style="--i:${i}" data-cl="${c.id}">
          <span class="client-logo" style="width:46px;height:46px">${c.logo_url ? `<img src="${esc(c.logo_url)}" alt="">` : I.building}</span>
          <span class="info"><b>${esc(c.name)}</b><small>${linked ? `${c.ig_username ? '@' + esc(c.ig_username) : ''}${c.ig_username && c.fb_page_id ? ' · ' : ''}${c.fb_page_id ? 'Facebook' : ''}${c.ad_account_id ? ' · Anúncios' : ''}` : 'Instagram não vinculado'}${r ? ` · último: ${periodLabel(r.period_start, r.period_end)}` : ''}</small></span>
          ${I.arrow}</button>`;
      }).join('') || emptyBox('Nenhum cliente cadastrado.')}</div>
    </div>`;
  bindCommon();
  view().querySelector('.rep-clients').onclick = (e) => { const b = e.target.closest('[data-cl]'); if (b) { state.relClient = b.dataset.cl; viewRelCliente(b.dataset.cl); } };
}

async function viewRelCliente(id) {
  const c = state.clients.find((x) => x.id === id) || (await api.clients()).find((x) => x.id === id);
  if (!c) { state.relClient = null; return viewRelatorios(); }
  const [list, fbs] = await Promise.all([api.reports(id).catch(() => []), api.feedbacks().catch(() => [])]);
  const fbBy = Object.fromEntries(fbs.map((f) => [f.report_id, f]));
  const linked = c.ig_user_id || c.fb_page_id || c.ad_account_id;
  const [qs, qu] = QUICK[0][1]();
  view().innerHTML = `
    <header class="top rise">
      <button class="icon-btn" id="rel-back" aria-label="Voltar">${I.back}</button>
      <div class="hello"><small>Relatórios</small><h1>${esc(c.name)}</h1></div>
    </header>
    <div class="page">
      <div class="dash">
        <div class="col-a">
          <section class="rep-gen card glow rise" style="--i:1">
            <h3 style="font-weight:500;margin-bottom:12px">Gerar relatório por período</h3>
            ${linked ? `
            <div class="rep-quick" id="rq">${QUICK.map(([l], i) => `<button type="button" data-q="${i}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
            <div class="row2">
              <div class="field"><label for="r-s">De</label><input class="input" type="date" id="r-s" value="${qs}" max="${isoToday()}"></div>
              <div class="field"><label for="r-u">Até</label><input class="input" type="date" id="r-u" value="${qu}" max="${isoToday()}"></div>
            </div>
            <div class="err" id="r-err"></div>
            <button class="btn btn-red" id="r-go">Gerar relatório ${I.arrow}</button>
            <p class="muted" style="font-size:12px;margin-top:10px;line-height:1.45">Busca os dados direto da Meta. Pode levar até 1 minuto.</p>`
            : `<p class="just" style="line-height:1.5">Vincule o Instagram e a página do Facebook deste cliente em Equipe → Clientes para gerar relatórios.</p>`}
          </section>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Relatórios salvos</h2><span>${list.length}</span></div>
          <div class="rep-list" id="rl">${list.length ? list.map((r, i) => `
            <button class="rep-item card rise" style="--i:${i}" data-r="${r.id}">
              <span class="ic">${I.chart}</span>
              <span class="info"><b>${periodLabel(r.period_start, r.period_end)}</b><small>${r.kind === 'mensal' ? 'Mensal automático' : 'Período personalizado'} · gerado ${ago(r.created_at)}${fbBy[r.id] ? ` · <span class="stars-mini">${starsHtml(fbBy[r.id].stars)}</span>` : ''}</small></span>
              ${I.arrow}</button>`).join('') : emptyBox('Nenhum relatório ainda.<br>Gere o primeiro ao lado.')}</div>
        </div>
      </div>
    </div>`;
  countUp(view());
  $('#rel-back').onclick = () => { state.relClient = null; viewRelatorios(); };
  $('#rl').onclick = async (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    try { openReport(await api.report(b.dataset.r), () => viewRelCliente(id)); } catch (er) { toast(er.message); }
  };
  const rq = $('#rq');
  if (rq) {
    rq.onclick = (e) => {
      const b = e.target.closest('[data-q]'); if (!b) return;
      const [s, u] = QUICK[+b.dataset.q][1]();
      $('#r-s').value = s; $('#r-u').value = u;
      rq.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    };
    $('#r-go').onclick = (e) => {
      const s = $('#r-s').value, u = $('#r-u').value;
      if (!s || !u) return ($('#r-err').textContent = 'Escolha as duas datas.');
      if (s > u) return ($('#r-err').textContent = 'A data inicial é depois da final.');
      $('#r-err').textContent = '';
      busy(e.currentTarget, async () => {
        try { const r = await api.generateReport(id, s, u); openReport(r, () => viewRelCliente(id)); }
        catch (er) { $('#r-err').textContent = er.message; }
      });
    };
  }
}

// Visualizador do relatório (tela cheia) + exportar PDF na horizontal
export const starsHtml = (n) => [1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}">★</i>`).join('');
const reportUrl = (token) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}relatorio.html?t=${token}${api.demo ? '&demo' : ''}`;

// link temporário (7 dias) para o cliente ver o relatório e avaliar
async function reportShareSheet(r) {
  const d = r.data;
  const fb = (await api.feedbacks().catch(() => [])).find((f) => f.report_id === r.id);
  openSheet(`
    <div class="sheet-head"><div><small class="muted">Enviar relatório ao cliente</small><h2>${esc(d.client.name)} · ${periodLabel(d.since, d.until)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="appr card glow" id="rs"><p class="muted" style="font-size:13px">Carregando…</p></div>
    <div class="section-title"><h2>Avaliação do cliente</h2></div>
    ${fb ? `<div class="fbk card"><div class="fbk-h"><span class="stars-mini big">${starsHtml(fb.stars)}</span><small class="muted">${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(fb.updated_at))}</small></div>${fb.comment ? `<p>${esc(fb.comment)}</p>` : '<p class="muted">Sem comentário.</p>'}</div>` : '<p class="muted" style="font-size:13px">O cliente ainda não avaliou este relatório.</p>'}`,
  (root) => {
    const box = $('#rs', root);
    const draw = (l) => {
      const valid = l && new Date(l.expires_at) > new Date();
      const url = valid ? reportUrl(l.token) : '';
      const days = valid ? Math.max(1, Math.ceil((new Date(l.expires_at) - Date.now()) / 864e5)) : 0;
      const msg = `Olá! Segue o relatório de resultados de ${periodLabel(d.since, d.until)}. Depois conta pra gente o que achou: ${url}`;
      box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${I.link} Link do relatório</b>${valid ? `<span class="tag solid">expira em ${days} dia${days > 1 ? 's' : ''}</span>` : ''}</div>
        ${valid ? `<p class="muted" style="font-size:13px;margin:8px 0 10px;line-height:1.45">O cliente vê o relatório, baixa o PDF e avalia com estrelas e comentário, sem cadastro.</p>
          <input class="input" readonly value="${esc(url)}" id="rs-url" style="font-size:13px;height:44px">
          <div class="att-add" style="grid-template-columns:1fr 1fr 1fr">
            <button class="btn btn-white btn-sm" id="rs-copy" style="width:100%">Copiar</button>
            <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">WhatsApp</a>
            <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="${esc(url)}">Abrir</a>
          </div>` : `<p class="muted" style="font-size:13px;margin:8px 0 10px">${l ? 'O link expirou.' : 'Ainda não há link para este relatório.'}</p>`}
        <button class="btn ${valid ? 'btn-ghost' : 'btn-red'} btn-sm" id="rs-new" style="width:100%;margin-top:6px">${valid ? 'Gerar novo link' : 'Gerar link de 7 dias'}</button>`;
      const cp = $('#rs-copy', box);
      if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(url); } catch { $('#rs-url', box).select(); document.execCommand('copy'); } toast('Link copiado!'); };
      $('#rs-new', box).onclick = (e) => busy(e.currentTarget, async () => {
        try { await api.newReportLink(r.id); draw(await api.reportLink(r.id)); toast(valid ? 'Novo link gerado. O anterior deixou de funcionar.' : 'Link gerado.'); } catch (er) { toast(er.message); }
      });
    };
    api.reportLink(r.id).then(draw).catch((er) => (box.innerHTML = `<p class="err">${esc(er.message)}</p>`));
  });
}

// =====================================================================
// SATISFAÇÃO DOS CLIENTES (avaliações dos relatórios)
// =====================================================================
const satTabs = () => `<nav class="tabs rise" id="sat-tabs"><button data-t="avaliacoes" class="${state.satTab !== 'pesquisas' ? 'on' : ''}">Avaliações dos relatórios</button><button data-t="pesquisas" class="${state.satTab === 'pesquisas' ? 'on' : ''}">Pesquisas de satisfação</button></nav>`;
function bindSatTabs() { const t = $('#sat-tabs'); if (t) t.onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { state.satTab = b.dataset.t; viewSatisfacao(); } }; }
export async function viewSatisfacao() {
  if (state.satTab === 'pesquisas') {
    view().innerHTML = `${topBar('Pesquisas e avaliações dos clientes', 'Satisfação', '')}<div class="page">${satTabs()}<div id="sv-box" style="margin-top:14px"><p class="muted">Carregando…</p></div></div>`;
    bindSatTabs();
    const { surveysPanel } = await import('./pesquisas.js');
    return surveysPanel($('#sv-box'), viewSatisfacao);
  }
  const [fbs, clients] = await Promise.all([api.feedbacks().catch(() => []), api.clients()]);
  state.clients = clients;
  const byClient = {};
  fbs.forEach((f) => { (byClient[f.client_id] ||= []).push(f); });
  const avg = (l) => (l.length ? l.reduce((a, f) => a + f.stars, 0) / l.length : 0);
  const all = avg(fbs);
  const top = fbs.filter((f) => f.stars >= 4).length;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: fbs.filter((f) => f.stars === n).length }));
  const maxD = Math.max(1, ...dist.map((x) => x.c));
  const cl = (id) => clients.find((c) => c.id === id) || { name: 'Cliente removido' };
  const fmtDT = (ts) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(ts));
  const filter = state.satClient || '';
  const shown = fbs.filter((f) => !filter || f.client_id === filter);
  view().innerHTML = `${topBar('Pesquisas e avaliações dos clientes', 'Satisfação', '')}
    <div class="page">${satTabs()}
      <div class="dash" style="margin-top:10px">
        <div class="col-a">
          <section class="hero rise" style="--i:1">
            <div class="label"><b>Satisfação geral</b><span>· ${fbs.length} avaliaç${fbs.length === 1 ? 'ão' : 'ões'}</span></div>
            <div class="big">${fbs.length ? all.toFixed(1).replace('.', ',') : '—'}<small> de 5</small></div>
            <span class="stars-mini big dark">${starsHtml(Math.round(all))}</span>
            <p style="margin-top:8px">${fbs.length ? `${Math.round((top / fbs.length) * 100)}% das avaliações com 4 ou 5 estrelas.` : 'Envie os relatórios aos clientes para receber avaliações.'}</p>
            <img class="seta-up" src="assets/img/seta.svg" alt="">
          </section>
          <section class="card chart-card rise" style="--i:2;margin-top:12px"><h3>Distribuição <small>quantas avaliações por nota</small></h3>
            <div class="sdist">${dist.map((x) => `<div><span>${x.n} ★</span><i><b style="width:${(x.c / maxD) * 100}%"></b></i><em>${x.c}</em></div>`).join('')}</div>
          </section>
          <div class="section-title"><h2>Por cliente</h2><span>média das avaliações</span></div>
          <div class="list">${Object.entries(byClient).sort((a, b) => avg(b[1]) - avg(a[1])).map(([cid, l], i) => `
            <button class="person card rise ${filter === cid ? 'sel' : ''}" style="--i:${i}" data-sc="${cid}">
              <span class="client-logo" style="width:40px;height:40px">${cl(cid).logo_url ? `<img src="${esc(cl(cid).logo_url)}" alt="">` : I.building}</span>
              <span class="info"><b>${esc(cl(cid).name)}</b><small>${l.length} avaliaç${l.length === 1 ? 'ão' : 'ões'} · última ${fmtDT(l[0].updated_at)}</small></span>
              <span class="sat-avg"><b>${avg(l).toFixed(1).replace('.', ',')}</b><span class="stars-mini">${starsHtml(Math.round(avg(l)))}</span></span>
            </button>`).join('') || emptyBox('Nenhuma avaliação ainda.')}</div>
        </div>
        <div class="col-b">
          <div class="section-title"><h2>Avaliações</h2><span>${filter ? `${esc(cl(filter).name)} · <button class="linkish" id="sc-all">ver todos</button>` : 'mais recentes primeiro'}</span></div>
          <div class="list" id="fb-list">${shown.map((f, i) => `
            <button class="fbk card rise" style="--i:${i}" data-rep="${f.report_id}">
              <span class="fbk-h"><span><b>${esc(cl(f.client_id).name)}</b><small class="muted">${f.reports ? 'Relatório ' + periodLabel(f.reports.period_start, f.reports.period_end) : 'Relatório removido'}</small></span>
                <span class="stars-mini big">${starsHtml(f.stars)}</span></span>
              ${f.comment ? `<p>“${esc(f.comment)}”</p>` : '<p class="muted">Sem comentário.</p>'}
              <span class="fbk-f"><small class="muted">Avaliado em ${fmtDT(f.updated_at)}</small>${f.reports ? `<span class="tag">${I.report} Abrir relatório</span>` : ''}</span>
            </button>`).join('') || emptyBox('Nenhuma avaliação ainda.')}</div>
        </div>
      </div>
    </div>`;
  bindCommon(); bindSatTabs();
  view().querySelectorAll('[data-sc]').forEach((b) => (b.onclick = () => { state.satClient = state.satClient === b.dataset.sc ? '' : b.dataset.sc; viewSatisfacao(); }));
  const sa = $('#sc-all'); if (sa) sa.onclick = () => { state.satClient = ''; viewSatisfacao(); };
  $('#fb-list').onclick = async (e) => {
    const b = e.target.closest('[data-rep]'); if (!b) return;
    try { const r = await api.report(b.dataset.rep); if (r) openReport(r, () => {}); } catch (er) { toast(er.message); }
  };
}

export function openReport(r, onClose) {
  const d = r.data;
  const el = document.createElement('div');
  el.className = 'rep-view';
  el.innerHTML = `
    <div class="rep-bar">
      <button class="icon-btn" data-x aria-label="Voltar">${I.back}</button>
      <div class="t"><b>${esc(d.client.name)}</b><small>${periodLabel(d.since, d.until)}</small></div>
      ${isManager() ? `<button class="icon-btn" data-del aria-label="Excluir relatório" title="Excluir">${I.x}</button>` : ''}
      <button class="btn btn-white btn-sm" data-share>${I.link} Enviar ao cliente</button>
      <button class="btn btn-red btn-sm" data-pdf>${I.file} Exportar PDF</button>
    </div>
    <div class="rep-scroll"><div class="rep-pages">${renderReport(d).replace(/<section class="rep-page">/g, '<div class="rep-fit"><section class="rep-page">').replace(/<\/section>/g, '</section></div>')}</div></div>`;
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  const fit = () => {
    const w = el.querySelector('.rep-scroll').clientWidth - 2 * parseInt(getComputedStyle(document.documentElement).getPropertyValue('--gutter') || 16, 10);
    el.classList.toggle('rep-m', w < 760);
    el.style.setProperty('--s', w < 760 ? '1' : Math.min(1, w / 1123).toFixed(4));
  };
  fit(); window.addEventListener('resize', fit);
  const close = () => { window.removeEventListener('resize', fit); el.remove(); document.body.style.overflow = ''; onClose && onClose(); };
  el.querySelector('[data-x]').onclick = close;
  const onKey = (e) => { if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); close(); } };
  document.addEventListener('keydown', onKey);
  const del = el.querySelector('[data-del]');
  if (del) del.onclick = async () => { if (!confirm('Excluir este relatório?')) return; try { await api.deleteReport(r.id); toast('Relatório excluído.'); close(); } catch (er) { toast(er.message); } };
  el.querySelector('[data-share]').onclick = () => reportShareSheet(r);
  el.querySelector('[data-pdf]').onclick = () => downloadPdf(renderReport(d), `Relatório ${d.client.name} - ${periodLabel(d.since, d.until)}`);
}

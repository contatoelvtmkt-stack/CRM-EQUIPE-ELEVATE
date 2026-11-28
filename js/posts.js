// Agendar posts (calendário dos posts de todos os clientes) e Redes conectadas
import { api, todayBR, addDays } from './api.js';
import { I, state, $, esc, toast, face, firstName, person, clientName, clientColor, isManager, FORMATS, emptyBox } from './ui.js';
import { taskSheet, newTaskSheet } from './tasks.js';
import { clientSheet, LOGO } from './admin.js';

const view = () => document.getElementById('view');
const TZ = 'America/Sao_Paulo';
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const hm = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const MONTHS_FULL = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const WDS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const head = (sub, title, right = '') => `<header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
  <div class="hello"><small>${sub}</small><h1>${title}</h1></div>${right}</header>`;

export function postStatus(t) {
  if (t.publish_status === 'publicado' || (t.stage === 'concluido' && t.ig_permalink)) return ['pub', 'Publicado'];
  if (t.publish_status === 'erro') return ['err', 'Erro ao publicar'];
  if (t.publish_status === 'fila' || t.publish_status === 'processando' || t.publish_status === 'publicando') return ['fila', 'Na fila'];
  if (t.scheduled_at) return ['ag', 'Agendado'];
  if (t.stage === 'agendamento') return ['conf', 'Para confirmar'];
  if (t.stage === 'revisao_cliente') return ['cli', 'Com o cliente'];
  if (t.stage === 'revisao_interna') return ['rev', 'Revisão interna'];
  if (t.stage === 'concluido') return ['pub', 'Concluído'];
  return ['prod', 'Em produção'];
}

let cursor = null, mode = 'mes', clientF = '';
export async function viewPosts() {
  const today = todayBR();
  if (!cursor) cursor = today.slice(0, 7);
  const [y, m] = cursor.split('-').map(Number);
  const pipe = await api.pipeline().catch((e) => { toast(e.message); return []; });
  const posts = pipe.filter((t) => t.post_at && (!clientF || t.client_id === clientF));
  const counts = posts.reduce((a, t) => { const k = postStatus(t)[0]; a[k] = (a[k] || 0) + 1; return a; }, {});
  const noDate = pipe.filter((t) => t.post_format && !t.post_at && t.stage !== 'concluido' && (!clientF || t.client_id === clientF));

  const first = `${cursor}-01`;
  const startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const gridStart = addDays(first, -startDow);
  const days = [...Array(42)].map((_, i) => addDays(gridStart, i));
  const byDay = new Map();
  posts.forEach((t) => { const d = dayOf(t.post_at); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); });
  byDay.forEach((l) => l.sort((a, b) => a.post_at.localeCompare(b.post_at)));
  const chip = (t) => { const [k] = postStatus(t); return `<button class="ps-chip st-${k}" data-t="${t.id}" title="${esc(t.title)}" style="--cc:${clientColor(state.clients.find((c) => c.id === t.client_id)) || 'var(--line-hi)'}"><span>${hm(t.post_at)}</span> ${esc(t.title)}</button>`; };
  const upcoming = posts.filter((t) => dayOf(t.post_at) >= today).sort((a, b) => a.post_at.localeCompare(b.post_at));

  view().innerHTML = `${head('Posts de todos os clientes', 'Agendar posts', `<button class="icon-btn" id="ps-new" aria-label="Novo post" title="Novo post">${I.plus}</button>`)}
    <div class="page">
      <div class="ps-stats rise">
        ${[['prod', 'Em produção'], ['rev', 'Revisão interna'], ['cli', 'Com o cliente'], ['conf', 'Para confirmar'], ['ag', 'Agendados'], ['fila', 'Na fila'], ['pub', 'Publicados'], ['err', 'Com erro']]
          .filter(([k]) => counts[k] || ['ag', 'pub', 'conf'].includes(k)).map(([k, l]) => `<span class="ps-stat st-${k}"><b>${counts[k] || 0}</b>${l}</span>`).join('')}
      </div>
      <div class="ag-bar rise">
        <div class="ag-nav">${mode === 'mes' ? `<button class="icon-btn" data-mv="-1" aria-label="Mês anterior">${I.back}</button><button class="icon-btn" data-mv="1" aria-label="Próximo mês">${I.arrow}</button><h2>${MONTHS_FULL[m - 1]} de ${y}</h2><button class="linkish" data-mv="0">Hoje</button>` : '<h2>Próximos posts</h2>'}</div>
        <div class="ag-tools">
          <div class="ag-seg"><button data-md="mes" class="${mode === 'mes' ? 'on' : ''}">Calendário</button><button data-md="lista" class="${mode === 'lista' ? 'on' : ''}">Lista</button></div>
          <select class="input ps-client" id="ps-c" aria-label="Filtrar por cliente"><option value="">Todos os clientes</option>${state.clients.map((c) => `<option value="${c.id}" ${clientF === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <button class="btn btn-red btn-sm" id="ps-new2">${I.plus} Novo post</button>
        </div>
      </div>
      ${mode === 'mes' ? `<div class="ag-grid card rise">
        ${WDS.map((w) => `<div class="ag-wd">${w}</div>`).join('')}
        ${days.map((d) => { const l = byDay.get(d) || []; return `<div class="ag-day ${d.slice(0, 7) !== cursor ? 'out' : ''} ${d === today ? 'today' : ''}" data-day="${d}">
          <span class="n">${Number(d.slice(8))}</span>${l.slice(0, 3).map(chip).join('')}${l.length > 3 ? `<button class="ag-more" data-day="${d}">+${l.length - 3} mais</button>` : ''}</div>`; }).join('')}
      </div>` : `<div class="list">${upcoming.length ? upcoming.map((t, i) => { const [k, l] = postStatus(t); return `<button class="cl-task card rise ps-row" style="--i:${i}" data-t="${t.id}">
          <span class="ps-when"><b>${dayOf(t.post_at).slice(8)}/${dayOf(t.post_at).slice(5, 7)}</b><small>${hm(t.post_at)}</small></span>
          <span class="info"><b>${esc(t.title)}</b><small>${esc(clientName(t.client_id) || 'Sem cliente')} · ${FORMATS[t.post_format] || 'Post'} · ${esc(firstName(person(t.assigned_to).name))}</small></span>
          <span class="ps-badge st-${k}">${l}</span></button>`; }).join('') : emptyBox('Nenhum post com data marcada daqui para frente.')}</div>`}
      ${noDate.length ? `<div class="section-title"><h2>Sem data de postagem</h2><span>${noDate.length}</span></div>
        <div class="list">${noDate.map((t) => `<button class="cl-task card" data-t="${t.id}"><span class="dot s-${t.stage}"></span><span class="info"><b>${esc(t.title)}</b><small>${esc(clientName(t.client_id) || 'Sem cliente')} · ${FORMATS[t.post_format]}</small></span>${I.arrow}</button>`).join('')}</div>` : ''}
      <div class="ag-legend ps-legend"><span class="st-prod">Em produção</span><span class="st-rev">Revisão</span><span class="st-cli">Com o cliente</span><span class="st-conf">Para confirmar</span><span class="st-ag">Agendado</span><span class="st-pub">Publicado</span><span class="st-err">Erro</span></div>
    </div>`;

  const all = pipe;
  view().querySelector('.ag-bar').onclick = (e) => {
    const mv = e.target.closest('[data-mv]');
    if (mv) { const v = Number(mv.dataset.mv); if (!v) cursor = today.slice(0, 7); else { const dt = new Date(Date.UTC(y, m - 1 + v, 1)); cursor = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`; } return viewPosts(); }
    const md = e.target.closest('[data-md]'); if (md) { mode = md.dataset.md; viewPosts(); }
  };
  $('#ps-c').onchange = (e) => { clientF = e.target.value; viewPosts(); };
  const newPost = (date) => newTaskSheet({ client_id: clientF || '', post_format: 'feed', post_at: date ? new Date(`${date}T10:00:00-03:00`).toISOString() : null }, () => viewPosts());
  $('#ps-new').onclick = $('#ps-new2').onclick = () => newPost();
  view().querySelector('.page').addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]');
    if (t) { const task = all.find((x) => x.id === t.dataset.t); if (task) taskSheet(task, () => viewPosts()); return; }
    const d = e.target.closest('.ag-day[data-day]');
    if (d && !e.target.closest('button')) newPost(d.dataset.day);
    const more = e.target.closest('.ag-more');
    if (more) { mode = 'lista'; viewPosts(); }
  });
}

// ---------------------------------------------------------------------
// Redes conectadas
// ---------------------------------------------------------------------
export async function viewRedes() {
  const list = state.clients;
  const st = (ok) => `<span class="tag ${ok ? 'ok' : ''}">${ok ? 'Conectado' : 'Pendente'}</span>`;
  const full = list.filter((c) => c.ig_user_id && c.fb_page_id && c.ad_account_id).length;
  view().innerHTML = `${head('Instagram, Facebook e anúncios de cada cliente', 'Redes conectadas')}
    <div class="page">
      <div class="ps-stats rise">
        <span class="ps-stat st-pub"><b>${list.filter((c) => c.ig_user_id).length}</b>Instagram</span>
        <span class="ps-stat st-cli"><b>${list.filter((c) => c.fb_page_id).length}</b>Facebook</span>
        <span class="ps-stat st-rev"><b>${list.filter((c) => c.ad_account_id).length}</b>Meta Ads</span>
        <span class="ps-stat"><b>${full}/${list.length}</b>completos</span>
      </div>
      <div class="card cfg-matrix rise" style="margin-top:12px"><div class="mx-scroll"><table class="rd-table">
        <thead><tr><th>Cliente</th><th><span class="rd-h">${LOGO.instagram} Instagram</span></th><th><span class="rd-h">${LOGO.facebook} Facebook</span></th><th><span class="rd-h w">${LOGO.meta} Meta Ads</span></th>${isManager() ? '<th></th>' : ''}</tr></thead>
        <tbody>${list.map((c) => `<tr>
          <td><span class="rd-cl"><span class="client-logo cl-logo" style="width:36px;height:36px;--cc:${clientColor(c) || 'var(--line-hi)'}">${c.logo_url ? `<img src="${esc(c.logo_url)}" alt="">` : `<b style="font-size:12px">${esc(c.name.slice(0, 2).toUpperCase())}</b>`}</span><b>${esc(c.name)}</b></span></td>
          <td>${st(c.ig_user_id)}<small>${c.ig_username ? '@' + esc(c.ig_username) : ''}</small></td>
          <td>${st(c.fb_page_id)}<small>${esc(c.fb_page_name || '')}</small></td>
          <td>${st(c.ad_account_id)}<small>${esc(c.ad_account_name || '')}</small></td>
          ${isManager() ? `<td><button class="btn btn-white btn-sm" data-link="${c.id}">${I.link} ${c.ig_user_id && c.ad_account_id ? 'Alterar' : 'Conectar'}</button></td>` : ''}
        </tr>`).join('')}</tbody></table></div></div>
      <p class="muted cfg-hint">Para conectar, o cliente compartilha a página, o Instagram e a conta de anúncios com a Elevate na Meta, e a Elevate atribui ao usuário do sistema "CRM Elevate". Depois é só clicar em Conectar e escolher as contas.</p>
    </div>`;
  view().querySelector('.rd-table').onclick = (e) => {
    const b = e.target.closest('[data-link]'); if (!b) return;
    const c = state.clients.find((x) => x.id === b.dataset.link);
    clientSheet(c, async () => { state.clients = await api.clients(); viewRedes(); }, true);
  };
}

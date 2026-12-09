// Agenda: reuniões, gravações, entregas, posts e datas comemorativas para planejar a pauta
import { api, todayBR, addDays } from './api.js';
import { I, state, $, esc, toast, openSheet, busy, face, firstName, person, clientName, isReviewer, isManager, MONTHS, ico } from './ui.js';
import { taskSheet } from './tasks.js';
import { datasEntre } from './datas.js';
import { google } from './google.js';

export const EV_KINDS = { reuniao: 'Reunião', gravacao: 'Gravação', entrega: 'Entrega', evento: 'Evento', outro: 'Outro' };
const WDS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS_FULL = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const TZ = 'America/Sao_Paulo';
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const hm = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const brIso = (date, time = '00:00') => new Date(`${date}T${time}:00-03:00`).toISOString();
const view = () => document.getElementById('view');
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };

let cursor = null; // 'AAAA-MM'
let scope = 'agencia';
const opt = () => ({ google: store.get('elvt-ag-goo') !== '0', entregas: store.get('elvt-ag-ent') !== '0', datas: store.get('elvt-ag-dat') !== '0', posts: store.get('elvt-ag-pos') !== '0' });

export async function viewAgenda() {
  const today = todayBR();
  if (!cursor) cursor = today.slice(0, 7);
  const [y, m] = cursor.split('-').map(Number);
  const first = `${cursor}-01`;
  const startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const gridStart = addDays(first, -startDow);
  const days = [...Array(42)].map((_, i) => addDays(gridStart, i));
  const gridEnd = days[41];
  const o = opt();
  const rev = isReviewer();
  // Google Agenda não segura a tela: usa o que já tem guardado e redesenha quando chegar
  const gFrom = brIso(gridStart), gTo = brIso(addDays(gridEnd, 1));
  const gc = o.google ? google._cache.get(`${gFrom}|${gTo}`) : null;
  const gevs = gc?.v || [];
  if (o.google && google.connected() && !(gc && Date.now() - gc.t < 60000)) {
    const cur = cursor;
    google.events(gFrom, gTo).then((v) => {
      if (state.tab === 'agenda' && cursor === cur && JSON.stringify(v) !== JSON.stringify(gevs) && !document.querySelector('#sheet-root .sheet')) viewAgenda();
    });
  }
  const [evs, pipe, mine] = await Promise.all([
    api.events(gFrom, gTo).catch((e) => { toast(e.message); return []; }),
    rev ? api.pipeline().catch(() => []) : Promise.resolve([]),
    rev ? Promise.resolve([]) : api.tasks({ from: gridStart, to: gridEnd, userId: state.me.id }).catch(() => [])
  ]);
  const linked = new Set(evs.map((e) => e.google_event_id).filter(Boolean));
  const tasks = rev ? pipe : mine;
  const items = [];
  const myOnly = scope === 'minha';
  for (const e of evs) {
    if (myOnly && !(e.created_by === state.me.id || (e.attendees || []).includes(state.me.id))) continue;
    items.push({ day: dayOf(e.starts_at), sort: e.all_day ? '00' : e.starts_at, t: e.all_day ? '' : hm(e.starts_at), title: e.title, kind: e.kind, ev: e });
  }
  if (!myOnly) for (const e of gevs) {
    if (linked.has(e.id)) continue; // já está na agenda do CRM
    items.push({ day: dayOf(e.starts_at), sort: e.all_day ? '00' : e.starts_at, t: e.all_day ? '' : hm(e.starts_at), title: e.title, kind: 'google', g: e });
  }
  if (o.entregas) for (const t of tasks) {
    if (!t.due_date || t.due_date < gridStart || t.due_date > gridEnd || t.stage === 'concluido') continue;
    if (myOnly && t.assigned_to !== state.me.id) continue;
    items.push({ day: t.due_date, sort: `${t.due_date}T23`, t: '', title: t.title, kind: 'entrega', task: t });
  }
  if (o.posts) for (const t of tasks) {
    if (!t.post_at) continue;
    const d = dayOf(t.post_at);
    if (d < gridStart || d > gridEnd) continue;
    if (myOnly && t.assigned_to !== state.me.id) continue;
    items.push({ day: d, sort: t.post_at, t: hm(t.post_at), title: t.title, kind: 'post', task: t });
  }
  const datas = o.datas ? datasEntre(gridStart, gridEnd) : [];
  const byDay = new Map();
  for (const it of items) { if (!byDay.has(it.day)) byDay.set(it.day, []); byDay.get(it.day).push(it); }
  byDay.forEach((l) => l.sort((a, b) => a.sort.localeCompare(b.sort)));
  const next = datasEntre(today, addDays(today, 60)).slice(0, 6);
  const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);

  view().innerHTML = `
    <header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
      <div class="hello"><small>Reuniões, gravações, entregas e datas para a pauta</small><h1>Agenda</h1></div>
      <button class="icon-btn" id="ag-new" aria-label="Novo compromisso" title="Novo compromisso">${I.plus}</button></header>
    <div class="page ag-page">
      <div class="ag-main">
        <div class="ag-bar rise">
          <div class="ag-nav"><button class="icon-btn" data-mv="-1" aria-label="Mês anterior">${I.back}</button><button class="icon-btn" data-mv="1" aria-label="Próximo mês">${I.arrow}</button>
            <h2>${MONTHS_FULL[m - 1]} de ${y}</h2><button class="linkish" data-mv="0">Hoje</button></div>
          <div class="ag-tools">
            <div class="ag-seg"><button data-sc="agencia" class="${scope === 'agencia' ? 'on' : ''}">Agência</button><button data-sc="minha" class="${scope === 'minha' ? 'on' : ''}">Minha agenda</button></div>
            ${google.connected() ? `<label class="ag-ck"><input type="checkbox" data-o="goo" ${o.google ? 'checked' : ''}> Google Agenda</label>` : ''}
            <label class="ag-ck"><input type="checkbox" data-o="ent" ${o.entregas ? 'checked' : ''}> Entregas</label>
            <label class="ag-ck"><input type="checkbox" data-o="pos" ${o.posts ? 'checked' : ''}> Posts</label>
            <label class="ag-ck"><input type="checkbox" data-o="dat" ${o.datas ? 'checked' : ''}> Datas comemorativas</label>
            <button class="btn btn-red btn-sm" id="ag-new2">${I.plus} Novo compromisso</button>
          </div>
        </div>
        <div class="ag-grid card rise" role="grid" aria-label="Calendário de ${MONTHS_FULL[m - 1]}">
          ${WDS.map((w) => `<div class="ag-wd" role="columnheader">${w}</div>`).join('')}
          ${days.map((d) => {
            const its = byDay.get(d) || [];
            const ds = datas.filter((x) => x.date === d);
            const all = [...ds.map((x) => ({ data: x })), ...its];
            const out = d.slice(0, 7) !== cursor;
            return `<div class="ag-day ${out ? 'out' : ''} ${d === today ? 'today' : ''}" data-day="${d}" role="gridcell">
              <span class="n">${Number(d.slice(8))}</span>
              ${all.slice(0, 3).map((it) => it.data
                ? `<span class="ag-it k-data" title="${esc(it.data.name)}">✦ ${esc(it.data.name)}</span>`
                : `<button class="ag-it k-${it.kind}" ${it.ev ? `data-ev="${it.ev.id}"` : it.g ? `data-gev="${esc(it.g.id)}"` : `data-task="${it.task.id}"`} title="${esc(it.title)}">${it.t ? `${it.t} ` : ''}${esc(it.title)}</button>`).join('')}
              ${all.length > 3 ? `<button class="ag-more" data-day="${d}">+${all.length - 3} mais</button>` : ''}
            </div>`;
          }).join('')}
        </div>
        <div class="ag-legend"><span class="k-reuniao">Reunião</span><span class="k-gravacao">Gravação</span><span class="k-entrega">Entrega</span><span class="k-post">Post</span><span class="k-data">Data comemorativa</span>${google.connected() ? '<span class="k-google">Google Agenda</span>' : ''}<span class="k-evento">Evento / outro</span></div>
      </div>
      <aside class="ag-side">
        <section class="card ag-next rise"><h3>${ico('agenda', I.spark)} Próximas datas para pauta</h3>
          ${next.map((x) => `<div class="nx"><span class="d">${x.date.slice(8)}/${x.date.slice(5, 7)}</span><div><b>${esc(x.name)}</b><small>${daysTo(x.date) === 0 ? 'hoje' : `em ${daysTo(x.date)} dia${daysTo(x.date) > 1 ? 's' : ''}`}</small></div></div>`).join('')}
        </section>
        ${google.connectCard()}
      </aside>
    </div>`;

  const all = { evs, tasks, gevs };
  view().querySelector('.ag-bar').onclick = (e) => {
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const v = Number(mv.dataset.mv);
      if (!v) cursor = today.slice(0, 7);
      else { const dt = new Date(Date.UTC(y, m - 1 + v, 1)); cursor = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`; }
      return viewAgenda();
    }
    const sc = e.target.closest('[data-sc]'); if (sc) { scope = sc.dataset.sc; viewAgenda(); }
  };
  view().querySelector('.ag-tools').onchange = (e) => {
    const k = e.target.dataset.o; if (!k) return;
    store.set(`elvt-ag-${k}`, e.target.checked ? '1' : '0'); viewAgenda();
  };
  $('#ag-new').onclick = $('#ag-new2').onclick = () => eventSheet({ date: today });
  view().querySelector('.ag-grid').onclick = (e) => {
    const ev = e.target.closest('[data-ev]'); if (ev) return eventSheet(all.evs.find((x) => x.id === ev.dataset.ev));
    const ge = e.target.closest('[data-gev]'); if (ge) return googleEventSheet(all.gevs.find((x) => x.id === ge.dataset.gev));
    const tk = e.target.closest('[data-task]'); if (tk) { const t = all.tasks.find((x) => x.id === tk.dataset.task); if (t) taskSheet(t); return; }
    const more = e.target.closest('.ag-more');
    const cell = e.target.closest('[data-day]');
    if (more || cell) dayList(cell.dataset.day, byDay.get(cell.dataset.day) || [], datas.filter((x) => x.date === cell.dataset.day), all);
  };
  google.bindConnect?.(view());
  if (state.agendaFocus) { const f = evs.find((x) => x.id === state.agendaFocus); state.agendaFocus = null; if (f) eventSheet(f); }
}

function dayList(day, its, ds, all) {
  const [yy, mm, dd] = day.split('-');
  openSheet(`
    <div class="sheet-head"><div><small class="muted">Agenda</small><h2>${Number(dd)} de ${MONTHS[Number(mm) - 1]} de ${yy}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="vg-agenda card" style="padding:4px 14px">
      ${ds.map((x) => `<div class="vg-ev k-data"><span class="t">${I.spark}</span><div><b>${esc(x.name)}</b><small>Data comemorativa</small></div></div>`).join('')}
      ${its.map((it) => `<div class="vg-ev k-${it.kind}" ${it.ev ? `data-ev="${it.ev.id}"` : it.g ? `data-gev="${esc(it.g.id)}"` : `data-task="${it.task.id}"`}><span class="t">${it.t || '—'}</span>
        <div><b>${esc(it.title)}</b><small>${it.kind === 'post' ? 'Post' : it.kind === 'google' ? 'Google Agenda' : EV_KINDS[it.kind]}${(it.ev?.client_id || it.task?.client_id) ? ' · ' + esc(clientName(it.ev?.client_id || it.task?.client_id)) : ''}</small></div>
        ${(it.ev?.meet_url || it.g?.meet_url) ? `<a class="btn btn-white btn-sm" href="${esc(it.ev?.meet_url || it.g.meet_url)}" target="_blank" rel="noopener">Entrar</a>` : ''}</div>`).join('')}
      ${!its.length && !ds.length ? '<p class="muted" style="font-size:13px;padding:10px 0">Nada marcado.</p>' : ''}
    </div>
    <div class="actions"><button class="btn btn-red" id="dl-new">${I.plus} Novo compromisso neste dia</button></div>`,
  (root, close) => {
    $('#dl-new', root).onclick = () => { close(); eventSheet({ date: day }); };
    root.querySelector('.vg-agenda').onclick = (e) => {
      if (e.target.closest('a')) return;
      const ev = e.target.closest('[data-ev]'); if (ev) { close(); eventSheet(all.evs.find((x) => x.id === ev.dataset.ev)); }
      const ge = e.target.closest('[data-gev]'); if (ge) { close(); googleEventSheet(all.gevs.find((x) => x.id === ge.dataset.gev)); }
      const tk = e.target.closest('[data-task]'); if (tk) { close(); const t = all.tasks.find((x) => x.id === tk.dataset.task); if (t) taskSheet(t); }
    };
  });
}

export function eventSheet(e = {}) {
  const editing = !!e.id;
  const canEdit = !editing || e.created_by === state.me.id || isManager();
  const date = e.starts_at ? dayOf(e.starts_at) : (e.date || todayBR());
  const t1 = e.starts_at && !e.all_day ? hm(e.starts_at) : '10:00';
  const t2 = e.ends_at && !e.all_day ? hm(e.ends_at) : '11:00';
  const att = new Set(e.attendees || (editing ? [] : [state.me.id]));
  const gOn = google.connected();
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${editing ? EV_KINDS[e.kind] || 'Compromisso' : 'Agenda'}</small><h2>${editing ? esc(e.title) : 'Novo compromisso'}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    ${e.meet_url ? `<a class="btn btn-red" href="${esc(e.meet_url)}" target="_blank" rel="noopener" style="margin-bottom:14px">${I.camera} Entrar na reunião</a>` : ''}
    <form id="evf">
      <fieldset ${canEdit ? '' : 'disabled'} style="border:0;display:contents">
      <div class="field"><label for="ev-t">Título</label><input class="input" id="ev-t" name="title" required maxlength="200" value="${esc(e.title || '')}" placeholder="Ex.: Reunião de resultados"></div>
      <div class="field"><label>Tipo</label><div class="seg" id="ev-k">${Object.entries(EV_KINDS).map(([k, v]) => `<button type="button" data-v="${k}" class="${(e.kind || 'reuniao') === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="row2">
        <div class="field"><label for="ev-d">Data</label><input class="input" id="ev-d" type="date" name="date" required value="${date}"></div>
        <div class="field"><label for="ev-c">Cliente</label><select class="input" id="ev-c" name="client_id"><option value="">Sem cliente / interno</option>${state.clients.map((c) => `<option value="${c.id}" ${e.client_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <label class="ag-ck" style="margin:-4px 0 12px"><input type="checkbox" id="ev-all" ${e.all_day ? 'checked' : ''}> Dia inteiro</label>
      <div class="row2" id="ev-times" ${e.all_day ? 'hidden' : ''}>
        <div class="field"><label for="ev-s">Início</label><input class="input" id="ev-s" type="time" value="${t1}"></div>
        <div class="field"><label for="ev-e">Fim</label><input class="input" id="ev-e" type="time" value="${t2}"></div>
      </div>
      <div class="field"><label>Participantes</label><div class="people" id="ev-p">${state.people.map((p) => `<button type="button" data-p="${p.id}" class="${att.has(p.id) ? 'on' : ''}">${face(p, 36)}${esc(firstName(p.name))}</button>`).join('')}</div></div>
      <div class="field"><label for="ev-l">Local</label><input class="input" id="ev-l" name="location" maxlength="200" value="${esc(e.location || '')}" placeholder="Endereço ou deixe vazio para online"></div>
      <div class="field"><label for="ev-m">Link da reunião</label>
        <div class="ev-meet"><input class="input" id="ev-m" name="meet_url" type="url" value="${esc(e.meet_url || '')}" placeholder="https://meet.google.com/…">
        ${gOn ? `<label class="ag-ck"><input type="checkbox" id="ev-gm" ${!editing && !e.meet_url ? 'checked' : ''}> Criar Google Meet e convidar os participantes</label>` : '<small class="muted">Quando o administrador conectar o Google da agência, o Meet é criado automaticamente.</small>'}</div></div>
      <div class="field"><label for="ev-ds">Descrição</label><textarea class="input" id="ev-ds" name="description" maxlength="4000">${esc(e.description || '')}</textarea></div>
      <label class="ag-ck" style="margin-bottom:14px"><input type="checkbox" id="ev-pv" ${e.private ? 'checked' : ''}> Privado (só você e os participantes veem)</label>
      </fieldset>
      <div class="err" id="ev-err"></div>
      <div class="actions">
        ${canEdit ? `<button class="btn btn-red" type="submit">${editing ? 'Salvar' : 'Criar compromisso'} ${I.arrow}</button>` : ''}
        ${editing && canEdit ? '<button class="btn btn-ghost" type="button" id="ev-del" style="color:var(--red-hi)">Excluir</button>' : ''}
      </div>
    </form>`,
  (root, close) => {
    let kind = e.kind || 'reuniao';
    $('#ev-k', root).onclick = (x) => { const b = x.target.closest('[data-v]'); if (!b) return; kind = b.dataset.v; root.querySelectorAll('#ev-k button').forEach((k) => k.classList.toggle('on', k === b)); };
    $('#ev-p', root).onclick = (x) => { const b = x.target.closest('[data-p]'); if (!b) return; if (att.has(b.dataset.p)) att.delete(b.dataset.p); else att.add(b.dataset.p); b.classList.toggle('on'); };
    $('#ev-all', root).onchange = (x) => { $('#ev-times', root).hidden = x.target.checked; };
    $('#evf', root).onsubmit = (x) => {
      x.preventDefault();
      const all = $('#ev-all', root).checked;
      const d = $('#ev-d', root).value;
      const s = $('#ev-s', root).value || '10:00', en = $('#ev-e', root).value || s;
      if (!all && en < s) { $('#ev-err', root).textContent = 'O fim precisa ser depois do início.'; return; }
      const row = {
        id: e.id, title: $('#ev-t', root).value.trim(), kind, all_day: all,
        starts_at: brIso(d, all ? '00:00' : s), ends_at: all ? brIso(addDays(d, 1), '00:00') : brIso(d, en),
        client_id: $('#ev-c', root).value || null, location: $('#ev-l', root).value.trim(), meet_url: $('#ev-m', root).value.trim() || null,
        description: $('#ev-ds', root).value.trim(), attendees: [...att], private: $('#ev-pv', root).checked
      };
      busy(x.submitter || root.querySelector('[type=submit]'), async () => {
        try {
          if ($('#ev-gm', root)?.checked) {
            const g = await google.createMeeting(row);
            row.meet_url = g.meet_url || row.meet_url; row.google_event_id = g.event_id || null;
          }
          await api.saveEvent(row);
          close(); toast(editing ? 'Compromisso atualizado.' : 'Compromisso criado.');
          if (state.tab === 'agenda') viewAgenda(); else state.render();
        } catch (er) { $('#ev-err', root).textContent = er.message; }
      });
    };
    const del = $('#ev-del', root);
    if (del) del.onclick = async () => {
      if (!confirm('Excluir este compromisso?')) return;
      try { await api.deleteEvent(e.id); close(); toast('Compromisso excluído.'); if (state.tab === 'agenda') viewAgenda(); else state.render(); } catch (er) { $('#ev-err', root).textContent = er.message; }
    };
  });
}

// compromisso que veio do Google Agenda da agência (só leitura; editar no Google)
export function googleEventSheet(e) {
  if (!e) return;
  const d = dayOf(e.starts_at); const [yy, mm, dd] = d.split('-');
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${google.logo} Google Agenda</small><h2>${esc(e.title)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <p style="margin-bottom:12px">${Number(dd)} de ${MONTHS[Number(mm) - 1]} de ${yy}${e.all_day ? ' · dia inteiro' : ` · ${hm(e.starts_at)} – ${hm(e.ends_at)}`}</p>
    ${e.location ? `<p class="muted" style="margin-bottom:12px">${esc(e.location)}</p>` : ''}
    ${e.description ? `<p style="white-space:pre-wrap;line-height:1.5;margin-bottom:12px">${esc(e.description)}</p>` : ''}
    ${e.attendees?.length ? `<p class="muted" style="font-size:13px;margin-bottom:12px">Participantes: ${e.attendees.map(esc).join(', ')}</p>` : ''}
    <div class="actions">
      ${e.meet_url ? `<a class="btn btn-red" href="${esc(e.meet_url)}" target="_blank" rel="noopener">${I.camera} Entrar na reunião</a>` : ''}
      <a class="btn btn-ghost" href="${esc(e.html_link || 'https://calendar.google.com/')}" target="_blank" rel="noopener">Abrir no Google Agenda</a>
    </div>`, () => {});
}

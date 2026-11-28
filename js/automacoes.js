// Automações do Instagram: comentário ou Direct com palavra-chave → conversa automática no Direct.
// Lista, construtor do fluxo com teste em formato de conversa e página de resultados (funil).
import { api } from './api.js';
import { I, state, $, esc, toast, face, clientName, clientColor, busy, emptyBox, ago, openSheet } from './ui.js';
import { brl } from './admin.js';

const view = () => document.getElementById('view');
const nid = () => 'n' + Math.random().toString(36).slice(2, 8);
export const NODE_TYPES = {
  mensagem: ['Mensagem', '#2f9be0', 'Texto no Direct, com botões opcionais'],
  pergunta: ['Pergunta', '#9b5de5', 'Pede uma informação e guarda (e-mail, WhatsApp, nome…)'],
  seguir: ['Seguir para receber', '#e0508f', 'Só continua se a pessoa seguir o perfil'],
  condicao: ['Condição', '#2fb37a', 'Divide o caminho em sim / não'],
  acao: ['Ação', '#e0912e', 'Marca etiqueta ou marca como lead'],
  esperar: ['Esperar', '#14a3a3', 'Pausa antes da próxima etapa (até 23h)'],
  webhook: ['Webhook', '#5a6cf0', 'Envia os dados para outro sistema'],
  humano: ['Passar para humano', '#ff4d4d', 'A equipe assume a conversa'],
  fim: ['Fim', '#8a8a9a', 'Encerra a conversa']
};
const SAVE_AS = { email: 'E-mail', telefone: 'WhatsApp / telefone', nome: 'Nome', texto: 'Texto livre' };
const head = (sub, title, right = '') => `<header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
  <div class="hello"><small>${sub}</small><h1>${title}</h1></div>${right}</header>`;

// ---------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------
export async function viewAutomacoes() {
  if (state.autoOpen) { const id = state.autoOpen; state.autoOpen = null; return resultados(id); }
  if (state.autoEdit) { const id = state.autoEdit; state.autoEdit = null; const a = (await api.automations().catch(() => [])).find((x) => x.id === id); if (a) return builder(structuredClone(a)); }
  const autos = await api.automations().catch((e) => { toast(e.message); return []; });
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const stats = await Promise.all(autos.map(async (a) => {
    const [runs, evs] = await Promise.all([api.automationRuns(a.id).catch(() => []), api.automationEvents(a.id, since).catch(() => [])]);
    return { inter: evs.filter((e) => e.kind === 'interacao').length, dms: runs.filter((r) => r.first_dm_at).length, leads: runs.filter((r) => r.is_lead).length, human: runs.filter((r) => r.status === 'humano').length };
  }));
  view().innerHTML = `${head('Comentou a palavra, recebe no Direct', 'Automações', `<button class="icon-btn" id="au-new" aria-label="Nova automação" title="Nova automação">${I.plus}</button>`)}
    <div class="page">
      <div class="section-title"><h2>Suas automações</h2><button class="btn btn-red btn-sm" id="au-new2" style="width:auto">${I.plus} Nova automação</button></div>
      ${autos.length ? `<div class="au-grid">${autos.map((a, i) => { const s = stats[i]; const c = state.clients.find((x) => x.id === a.client_id); return `
        <div class="card au-card rise" style="--i:${i};--cc:${clientColor(c) || 'var(--line-hi)'}">
          <div class="au-card-h"><span class="au-dot ${a.active ? 'on' : ''}"></span><div><b>${esc(a.name)}</b><small>${esc(clientName(a.client_id) || 'Cliente')}${c?.ig_username ? ' · @' + esc(c.ig_username) : ''}</small></div>
            <label class="sw" title="${a.active ? 'Ativa' : 'Pausada'}"><input type="checkbox" data-tg="${a.id}" ${a.active ? 'checked' : ''} aria-label="Ativar automação"><i aria-hidden="true"></i></label></div>
          <div class="au-kw">${(a.trigger?.keywords || []).map((k) => `<span class="tag">${esc(k)}</span>`).join('') || '<span class="muted">qualquer comentário</span>'}<span class="muted">· ${{ comentario: 'comentários', direct: 'Direct', ambos: 'comentários e Direct' }[a.trigger?.source || 'comentario']} · ${a.trigger?.task_root && !(a.trigger?.posts || []).length ? 'liga quando o post for publicado' : (a.trigger?.posts || []).length ? `${a.trigger.posts.length} publicaç${a.trigger.posts.length > 1 ? 'ões' : 'ão'}` : 'todas as publicações'}</span></div>
          <div class="au-nums"><span><b>${s.inter}</b>interações</span><span><b>${s.dms}</b>Direct enviados</span><span><b>${s.leads}</b>leads</span>${s.human ? `<span class="hot"><b>${s.human}</b>para atender</span>` : ''}</div>
          <div class="au-acts"><button class="btn btn-white btn-sm" data-res="${a.id}">Resultados</button><button class="btn btn-ghost btn-sm" data-ed="${a.id}">${I.pencil} Editar fluxo</button></div>
        </div>`; }).join('')}</div>`
      : emptyBox('Nenhuma automação ainda.<br>Crie uma para responder comentários com uma mensagem no Direct.')}
      <div class="ap-box" style="margin-top:18px"><b>${I.info} Como funciona</b><p>Quando alguém comenta a palavra-chave num post do cliente (ou manda no Direct), o CRM responde o comentário e envia a conversa no Direct: perguntas, botões, "seguir para receber" e passagem para a equipe. As conversas e os leads aparecem nos resultados de cada automação.</p></div>
    </div>`;
  const novo = () => builder({ name: 'Nova automação', client_id: state.clients.find((c) => c.ig_user_id)?.id || state.clients[0]?.id, active: false, trigger: { source: 'comentario', keywords: [], match: 'contem', public_replies: ['Te mandei no direct! 📩'] }, flow: { nodes: [{ id: nid(), type: 'mensagem', text: 'Oi {usuario}! Aqui está o que você pediu:', buttons: [] }, { id: nid(), type: 'fim' }] } });
  $('#au-new').onclick = $('#au-new2').onclick = novo;
  view().querySelector('.page').onclick = (e) => {
    const r = e.target.closest('[data-res]'); if (r) return resultados(r.dataset.res);
    const ed = e.target.closest('[data-ed]'); if (ed) return builder(structuredClone(autos.find((a) => a.id === ed.dataset.ed)));
  };
  view().querySelector('.page').onchange = async (e) => {
    const id = e.target.dataset.tg; if (!id) return;
    const a = autos.find((x) => x.id === id);
    try {
      if (e.target.checked) await api.igSubscribe(a.client_id).catch((er) => toast(`Aviso: ${er.message}`));
      await api.saveAutomation({ ...a, active: e.target.checked }); toast(e.target.checked ? 'Automação ativada.' : 'Automação pausada.'); viewAutomacoes();
    } catch (er) { toast(er.message); e.target.checked = !e.target.checked; }
  };
}

// ---------------------------------------------------------------------
// Construtor do fluxo + teste em formato de conversa
// ---------------------------------------------------------------------
function builder(a) {
  a.flow = a.flow || { nodes: [] };
  a.trigger = a.trigger || {};
  const N = () => a.flow.nodes;
  const opts = (sel, extra = '') => `<option value="">${extra || 'Próxima etapa'}</option>${N().map((n, i) => `<option value="${n.id}" ${sel === n.id ? 'selected' : ''}>${i + 1}. ${NODE_TYPES[n.type][0]}${n.text ? ' · ' + esc(n.text.slice(0, 24)) : ''}</option>`).join('')}`;
  const card = (n, i) => {
    const [label, color] = NODE_TYPES[n.type];
    const body = {
      mensagem: () => `<textarea class="input" data-f="text" rows="3" maxlength="1000" placeholder="Texto da mensagem (use {usuario} para o @ da pessoa)">${esc(n.text || '')}</textarea>
        <div class="fl-btns">${(n.buttons || []).map((b, bi) => `<div class="fl-btn"><input class="input" data-b="${bi}" maxlength="20" value="${esc(b.title)}" placeholder="Texto do botão" aria-label="Botão ${bi + 1}"><select class="input" data-bn="${bi}" aria-label="Para onde vai">${opts(b.next)}</select><button type="button" class="icon-btn" data-rb="${bi}" aria-label="Remover botão">${I.x}</button></div>`).join('')}
        ${(n.buttons || []).length < 3 ? `<button type="button" class="linkish" data-ab>${I.plus} Botão de resposta</button>` : ''}</div>`,
      pergunta: () => `<textarea class="input" data-f="text" rows="2" maxlength="1000" placeholder="Ex.: Me passa seu WhatsApp com DDD?">${esc(n.text || '')}</textarea>
        <label class="fl-l">Guardar como <select class="input" data-f="save_as">${Object.entries(SAVE_AS).map(([k, v]) => `<option value="${k}" ${n.save_as === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`,
      seguir: () => `<textarea class="input" data-f="text" rows="2" maxlength="1000" placeholder="Para receber, é só seguir o perfil e tocar no botão">${esc(n.text || '')}</textarea>
        <div class="fl-row"><label class="fl-l">Botão <input class="input" data-f="button" maxlength="20" value="${esc(n.button || 'Já segui')}"></label></div>
        <div class="fl-row"><label class="fl-l">Se segue <select class="input" data-f="yes">${opts(n.yes)}</select></label><label class="fl-l">Se não seguir <select class="input" data-f="no">${opts(n.no)}</select></label></div>`,
      condicao: () => `<div class="fl-row"><label class="fl-l">Se <select class="input" data-f="field">${[['segue', 'segue o perfil'], ['lead', 'já é lead'], ['tag', 'tem a etiqueta'], ['resposta', 'última resposta contém']].map(([k, v]) => `<option value="${k}" ${n.field === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        ${['tag', 'resposta'].includes(n.field) ? `<label class="fl-l">Valor <input class="input" data-f="value" value="${esc(n.value || '')}"></label>` : ''}</div>
        <div class="fl-row"><label class="fl-l">Sim → <select class="input" data-f="yes">${opts(n.yes)}</select></label><label class="fl-l">Não → <select class="input" data-f="no">${opts(n.no)}</select></label></div>`,
      acao: () => `<div class="fl-row"><label class="fl-l">Fazer <select class="input" data-f="kind">${[['tag', 'Marcar etiqueta'], ['lead', 'Marcar como lead']].map(([k, v]) => `<option value="${k}" ${n.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        ${n.kind !== 'lead' ? `<label class="fl-l">Etiqueta <input class="input" data-f="value" value="${esc(n.value || '')}" placeholder="ex.: cupom-15"></label>` : ''}</div>`,
      esperar: () => `<label class="fl-l">Esperar <select class="input" data-f="minutes">${[[5, '5 minutos'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [360, '6 horas'], [720, '12 horas'], [1380, '23 horas']].map(([v, l]) => `<option value="${v}" ${Number(n.minutes) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`,
      webhook: () => `<input class="input" data-f="url" type="url" value="${esc(n.url || '')}" placeholder="https://… (recebe os dados da conversa em JSON)">`,
      humano: () => `<textarea class="input" data-f="text" rows="2" maxlength="1000" placeholder="Mensagem antes de passar (opcional)">${esc(n.text || '')}</textarea><small class="muted">A conversa aparece em "Para atender" nos resultados.</small>`,
      fim: () => '<small class="muted">A conversa termina aqui.</small>'
    }[n.type]();
    const showNext = !['condicao', 'seguir', 'fim', 'humano'].includes(n.type) && !(n.type === 'mensagem' && n.buttons?.length);
    return `<div class="fl-node" data-n="${n.id}" style="--nc:${color}">
      <div class="fl-node-h"><span class="fl-num">${i + 1}</span><b>${label}</b>
        <span class="fl-tools"><button type="button" class="icon-btn" data-up="${n.id}" aria-label="Subir" ${i ? '' : 'disabled'}>${I.back}</button><button type="button" class="icon-btn" data-del="${n.id}" aria-label="Remover etapa">${I.trash}</button></span></div>
      ${body}
      ${showNext ? `<label class="fl-l fl-next">Depois → <select class="input" data-f="next">${opts(n.next, 'Próxima etapa da lista')}</select></label>` : ''}
    </div>`;
  };

  view().innerHTML = `
    <div class="page au-builder" style="padding-top:18px">
      <button class="linkish cl-back" id="fl-back">${I.back} Automações</button>
      <div class="au-top card rise">
        <input class="input au-name" id="fl-name" value="${esc(a.name)}" maxlength="120" aria-label="Nome da automação">
        <select class="input" id="fl-client" aria-label="Cliente">${state.clients.map((c) => `<option value="${c.id}" ${a.client_id === c.id ? 'selected' : ''}>${esc(c.name)}${c.ig_user_id ? '' : ' (Instagram não vinculado)'}</option>`).join('')}</select>
        <label class="ag-ck"><input type="checkbox" id="fl-active" ${a.active ? 'checked' : ''}> Ativa</label>
        <button class="btn btn-red btn-sm" id="fl-save">Salvar</button>
        ${a.id ? `<button class="icon-btn" id="fl-del" aria-label="Excluir automação" title="Excluir automação">${I.trash}</button>` : ''}
      </div>
      <div class="fl-palette rise">${Object.entries(NODE_TYPES).map(([k, [l, c]]) => `<button type="button" class="fl-chip" data-add="${k}" style="--nc:${c}" title="${NODE_TYPES[k][2]}">${l}</button>`).join('')}</div>
      <div class="au-cols">
        <div class="fl-col">
          <div class="fl-node fl-trigger" style="--nc:#f08c2e">
            <div class="fl-node-h"><span class="fl-num">${I.bolt}</span><b>Gatilho</b></div>
            <div class="fl-row"><label class="fl-l">Quando alguém <select class="input" id="tr-src">${[['comentario', 'comentar num post'], ['direct', 'mandar no Direct'], ['ambos', 'comentar ou mandar no Direct']].map(([k, v]) => `<option value="${k}" ${(a.trigger.source || 'comentario') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
              <label class="fl-l">a palavra <select class="input" id="tr-match"><option value="contem" ${a.trigger.match !== 'exata' ? 'selected' : ''}>contém</option><option value="exata" ${a.trigger.match === 'exata' ? 'selected' : ''}>é exatamente</option></select></label></div>
            <label class="fl-l">Palavras-chave (separe por vírgula) <input class="input" id="tr-kw" value="${esc((a.trigger.keywords || []).join(', '))}" placeholder="ebook, quero, link"></label>
            <label class="fl-l">Respostas públicas no comentário (uma por linha, sorteada) <textarea class="input" id="tr-rep" rows="2">${esc((a.trigger.public_replies || []).join('\n'))}</textarea></label>
            <div class="fl-l">Em quais publicações?
              <div class="seg" id="tr-scope">${a.trigger.task_root ? `<button type="button" data-v="post" class="${(a.trigger.posts || []).length ? '' : 'on'}">Post da tarefa</button>` : ''}<button type="button" data-v="todas" class="${(a.trigger.posts || []).length || a.trigger.task_root ? '' : 'on'}">Todas as publicações</button><button type="button" data-v="escolher" class="${(a.trigger.posts || []).length ? 'on' : ''}">Escolher publicações</button></div>
              ${a.trigger.task_root && !(a.trigger.posts || []).length ? '<small class="muted" id="tr-post-note">Criada junto com um post agendado: liga sozinha quando o CRM publicar esse post.</small>' : ''}</div>
            <div id="tr-media" ${(a.trigger.posts || []).length ? '' : 'hidden'}><p class="muted" style="font-size:13px">Carregando publicações…</p></div>
          </div>
          <div id="fl-nodes" class="fl-nodes"></div>
        </div>
        <aside class="card au-sim">
          <div class="au-sim-h"><b>Testar conversa</b><button class="icon-btn" id="sim-reset" aria-label="Recomeçar">${I.refresh}</button></div>
          <label class="ag-ck" style="padding:0 12px"><input type="checkbox" id="sim-follow"> Simular que a pessoa segue o perfil</label>
          <div class="au-sim-msgs" id="sim"></div>
          <form class="jia-form" id="sim-f"><input class="input" id="sim-in" placeholder="Mensagem ou comentário…" aria-label="Mensagem de teste"><button class="btn btn-red" aria-label="Enviar">${I.send}</button></form>
        </aside>
      </div>
    </div>`;

  const drawNodes = () => { $('#fl-nodes').innerHTML = N().map(card).join('') || '<p class="muted">Adicione as etapas pela barra acima.</p>'; };
  drawNodes();
  const node = (el) => N().find((n) => n.id === el.closest('[data-n]')?.dataset.n);
  const box = $('#fl-nodes');
  box.oninput = (e) => {
    const n = node(e.target); if (!n) return;
    if (e.target.dataset.f && e.target.tagName !== 'SELECT') n[e.target.dataset.f] = e.target.value;
    if (e.target.dataset.b !== undefined) n.buttons[Number(e.target.dataset.b)].title = e.target.value;
  };
  box.onchange = (e) => {
    const n = node(e.target); if (!n) return;
    const f = e.target.dataset.f;
    if (f && e.target.tagName === 'SELECT') { n[f] = e.target.value || null; if (['field', 'kind'].includes(f)) drawNodes(); }
    if (e.target.dataset.bn !== undefined) n.buttons[Number(e.target.dataset.bn)].next = e.target.value || null;
  };
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const n = node(b); if (!n) return;
    if (b.dataset.del !== undefined) { if (!confirm('Remover esta etapa?')) return; a.flow.nodes = N().filter((x) => x.id !== n.id); N().forEach((x) => { ['next', 'yes', 'no'].forEach((k) => { if (x[k] === n.id) x[k] = null; }); (x.buttons || []).forEach((bb) => { if (bb.next === n.id) bb.next = null; }); }); }
    if (b.dataset.up !== undefined) { const i = N().indexOf(n); if (i > 0) [N()[i - 1], N()[i]] = [N()[i], N()[i - 1]]; }
    if (b.dataset.ab !== undefined) (n.buttons ||= []).push({ title: '', next: null });
    if (b.dataset.rb !== undefined && confirm('Remover este botão?')) n.buttons.splice(Number(b.dataset.rb), 1);
    drawNodes();
  };
  view().querySelector('.fl-palette').onclick = (e) => {
    const b = e.target.closest('[data-add]'); if (!b) return;
    const t = b.dataset.add;
    const base = { id: nid(), type: t };
    if (t === 'mensagem') Object.assign(base, { text: '', buttons: [] });
    if (t === 'pergunta') Object.assign(base, { text: '', save_as: 'email' });
    if (t === 'seguir') Object.assign(base, { text: 'Para receber, é só seguir o perfil e tocar no botão 😉', button: 'Já segui' });
    if (t === 'condicao') Object.assign(base, { field: 'segue' });
    if (t === 'acao') Object.assign(base, { kind: 'tag', value: '' });
    if (t === 'esperar') Object.assign(base, { minutes: 60 });
    const endI = N().findIndex((n) => n.type === 'fim');
    if (endI >= 0 && t !== 'fim') N().splice(endI, 0, base); else N().push(base);
    drawNodes();
    box.querySelector(`[data-n="${base.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const readTrigger = () => {
    a.name = $('#fl-name').value.trim() || 'Automação';
    a.client_id = $('#fl-client').value;
    a.active = $('#fl-active').checked;
    const keep = a.trigger?.task_root && postScope === 'post' ? { task_root: a.trigger.task_root, activate_on_publish: a.trigger.activate_on_publish !== false } : {};
    a.trigger = {
      ...keep,
      source: $('#tr-src').value, match: $('#tr-match').value,
      keywords: $('#tr-kw').value.split(',').map((s) => s.trim()).filter(Boolean),
      public_replies: $('#tr-rep').value.split('\n').map((s) => s.trim()).filter(Boolean),
      posts: postScope === 'escolher' ? [...chosen] : []
    };
  };
  // ---- escolher as publicações do Instagram ----
  let postScope = (a.trigger.posts || []).length ? 'escolher' : a.trigger.task_root ? 'post' : 'todas';
  const chosen = new Set(a.trigger.posts || []);
  let media = null, mediaFor = null;
  const drawMedia = async () => {
    const box = $('#tr-media'); if (!box || postScope !== 'escolher') return;
    const cid = $('#fl-client').value;
    if (mediaFor !== cid) {
      media = null; mediaFor = cid;
      box.innerHTML = '<p class="muted" style="font-size:13px">Carregando publicações…</p>';
      try { media = (await api.igMedia(cid)).media; } catch (er) { box.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
    }
    box.innerHTML = media.length ? `<p class="muted" style="font-size:12px;margin-bottom:8px">${chosen.size ? `${chosen.size} selecionada${chosen.size > 1 ? 's' : ''}` : 'Toque nas publicações em que a automação vai funcionar'}</p>
      <div class="ig-pick">${media.map((m) => `<button type="button" class="ig-post ${chosen.has(m.id) ? 'on' : ''}" data-mid="${esc(m.id)}" title="${esc((m.caption || '').slice(0, 120))}">
        <img src="${esc(m.thumbnail_url || m.media_url || '')}" alt="" loading="lazy"><span class="ig-ck">${I.check}</span>
        <span class="ig-meta">${{ VIDEO: 'Reels', CAROUSEL_ALBUM: 'Carrossel', IMAGE: 'Foto' }[m.media_type] || 'Post'} · ${new Date(m.timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</span></button>`).join('')}</div>`
      : '<p class="muted" style="font-size:13px">Nenhuma publicação encontrada neste Instagram.</p>';
  };
  $('#tr-scope').onclick = (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return; postScope = b.dataset.v;
    view().querySelectorAll('#tr-scope button').forEach((x) => x.classList.toggle('on', x === b));
    $('#tr-media').hidden = postScope !== 'escolher'; const nt = $('#tr-post-note'); if (nt) nt.hidden = postScope !== 'post'; drawMedia();
  };
  $('#tr-media').onclick = (e) => { const b = e.target.closest('[data-mid]'); if (!b) return; if (chosen.has(b.dataset.mid)) chosen.delete(b.dataset.mid); else chosen.add(b.dataset.mid); drawMedia(); };
  $('#fl-client').addEventListener('change', () => { chosen.clear(); drawMedia(); });
  drawMedia();
  const delBtn = $('#fl-del');
  if (delBtn) delBtn.onclick = async () => {
    if (!confirm(`Excluir a automação "${a.name}"? As conversas e os resultados dela também serão apagados.`)) return;
    try { await api.deleteAutomation(a.id); toast('Automação excluída.'); viewAutomacoes(); } catch (er) { toast(er.message); }
  };
  $('#fl-back').onclick = () => viewAutomacoes();
  $('#fl-save').onclick = (e) => {
    readTrigger();
    const bad = N().find((n) => ['mensagem', 'pergunta'].includes(n.type) && !String(n.text || '').trim());
    if (bad) return toast(`A etapa ${N().indexOf(bad) + 1} (${NODE_TYPES[bad.type][0]}) está sem texto.`);
    if (!N().length) return toast('Adicione pelo menos uma etapa.');
    if (postScope === 'escolher' && !chosen.size) return toast('Escolha pelo menos uma publicação, ou marque "Todas as publicações".');
    busy(e.currentTarget, async () => {
      try {
        if (a.active) await api.igSubscribe(a.client_id).catch((er) => toast(`Aviso: ${er.message}`));
        const saved = await api.saveAutomation(a); a.id = saved.id; toast('Automação salva.');
      } catch (er) { toast(er.message); }
    });
  };

  // ---- simulador (mesma lógica do robô) ----
  const sim = { node: null, waiting: null, data: {}, tags: [], tries: 0, lead: false, started: false, last: '' };
  const simBox = $('#sim');
  const bubble = (who, html) => { simBox.insertAdjacentHTML('beforeend', `<div class="sim-m ${who}">${html}</div>`); simBox.scrollTop = simBox.scrollHeight; };
  const note = (t) => bubble('note', esc(t));
  const fillT = (t) => esc(String(t || '').replace(/\{usuario\}/gi, '@voce'));
  const nextOf = (n) => n.next || N()[N().indexOf(n) + 1]?.id || null;
  const byId = (id) => N().find((n) => n.id === id);
  const follows = () => $('#sim-follow').checked;
  const send = (text, buttons = []) => bubble('bot', `${fillT(text).replace(/\n/g, '<br>')}${buttons.length ? `<div class="sim-qr">${buttons.map((b, i) => `<button type="button" data-qr="${i}">${esc(b.title || 'Botão')}</button>`).join('')}</div>` : ''}`);
  const run = (id) => {
    let guard = 0; const pend = [];
    const flush = (btns = []) => { if (pend.length) { send(pend.join('\n\n'), btns); pend.length = 0; } };
    while (id && guard++ < 30) {
      const n = byId(id); if (!n) break; sim.node = n;
      if (n.type === 'mensagem') { pend.push(n.text); if (n.buttons?.length) { flush(n.buttons); sim.waiting = n; return; } id = nextOf(n); continue; }
      if (n.type === 'pergunta') { pend.push(n.text); flush(); sim.waiting = n; return; }
      if (n.type === 'seguir') { if (follows()) { id = n.yes || nextOf(n); continue; } pend.push(n.text); flush([{ title: n.button || 'Já segui' }]); sim.waiting = n; sim.tries = 0; return; }
      if (n.type === 'condicao') { const ok = n.field === 'segue' ? follows() : n.field === 'lead' ? sim.lead : n.field === 'tag' ? sim.tags.includes(n.value) : String(sim.last).toLowerCase().includes(String(n.value || '').toLowerCase()); note(`Condição: ${ok ? 'sim' : 'não'}`); id = ok ? n.yes : n.no; continue; }
      if (n.type === 'acao') { if (n.kind === 'lead') { sim.lead = true; note('Marcado como lead'); } else if (n.value) { sim.tags.push(n.value); note(`Etiqueta: ${n.value}`); } id = nextOf(n); continue; }
      if (n.type === 'esperar') { flush(); note(`Espera ${n.minutes >= 60 ? n.minutes / 60 + 'h' : n.minutes + ' min'} (no teste, pula na hora)`); id = nextOf(n); continue; }
      if (n.type === 'webhook') { note(`Webhook: envia os dados para ${n.url || '(sem endereço)'}`); id = nextOf(n); continue; }
      if (n.type === 'humano') { if (n.text) pend.push(n.text); flush(); note('Passou para a equipe atender'); sim.waiting = null; return; }
      flush(); note('Fim do fluxo'); sim.waiting = null; return;
    }
    flush(); note('Fim do fluxo'); sim.waiting = null;
  };
  const reply = (text, btnIndex) => {
    sim.last = text;
    const n = sim.waiting;
    if (!sim.started) {
      readTrigger();
      const kws = a.trigger.keywords.map((k) => k.toLowerCase());
      const tx = text.toLowerCase();
      bubble('user', `${a.trigger.source === 'direct' ? '' : '<small>comentário</small> '}${esc(text)}`);
      if (kws.length && !kws.some((k) => (a.trigger.match === 'exata' ? tx === k : tx.includes(k)))) return note('Não tem a palavra-chave: o robô não responde.');
      sim.started = true;
      if (a.trigger.source !== 'direct' && a.trigger.public_replies[0]) note(`Resposta no comentário: "${a.trigger.public_replies[0]}"`);
      return run(N()[0]?.id);
    }
    bubble('user', esc(text));
    if (!n) return note('A conversa já terminou. Toque em ↻ para recomeçar.');
    if (n.type === 'mensagem') { const b = n.buttons[btnIndex ?? n.buttons.findIndex((x) => x.title.toLowerCase() === text.toLowerCase())]; if (!b) return send('Toque em uma das opções abaixo 👇', n.buttons); return run(b.next || nextOf(n)); }
    if (n.type === 'pergunta') {
      let v = text.trim();
      if (n.save_as === 'email') v = (text.match(/[^\s@]+@[^\s@]+\.[^\s@]{2,}/) || [''])[0];
      if (n.save_as === 'telefone') { const d = text.replace(/\D/g, ''); v = d.length >= 10 && d.length <= 13 ? d : ''; }
      if (!v) return send(n.save_as === 'email' ? 'Hmm, não reconheci esse e-mail. Pode mandar de novo?' : 'Pode mandar seu WhatsApp com DDD? Ex.: 11 98888-7777');
      sim.data[n.save_as] = v;
      if (['email', 'telefone'].includes(n.save_as) && !sim.lead) { sim.lead = true; note(`Lead: ${SAVE_AS[n.save_as]} ${v}`); }
      return run(nextOf(n));
    }
    if (n.type === 'seguir') { if (follows()) return run(n.yes || nextOf(n)); sim.tries++; if (sim.tries >= 2) return run(n.no || nextOf(n)); return send('Ainda não apareceu que você segue 🤔 Segue o perfil e toque de novo:', [{ title: n.button || 'Já segui' }]); }
  };
  const reset = () => { Object.assign(sim, { node: null, waiting: null, data: {}, tags: [], tries: 0, lead: false, started: false, last: '' }); simBox.innerHTML = `<p class="muted sim-tip">Escreva um comentário com a palavra-chave para ver exatamente o que a pessoa vai receber.</p>`; };
  reset();
  $('#sim-reset').onclick = reset;
  $('#sim-f').onsubmit = (e) => { e.preventDefault(); const v = $('#sim-in').value.trim(); if (!v) return; $('#sim-in').value = ''; reply(v); };
  simBox.onclick = (e) => { const b = e.target.closest('[data-qr]'); if (!b || !sim.waiting) return; const n = sim.waiting; const title = n.type === 'seguir' ? (n.button || 'Já segui') : n.buttons[Number(b.dataset.qr)].title; reply(title, n.type === 'mensagem' ? Number(b.dataset.qr) : undefined); };
}

// ---------------------------------------------------------------------
// Resultados (funil)
// ---------------------------------------------------------------------
async function resultados(id) {
  const autos = await api.automations().catch(() => []);
  const a = autos.find((x) => x.id === id);
  if (!a) return viewAutomacoes();
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [runs, evs] = await Promise.all([api.automationRuns(id).catch(() => []), api.automationEvents(id, since).catch(() => [])]);
  const inter = evs.filter((e) => e.kind === 'interacao');
  const used = runs.length;
  const dms = runs.filter((r) => r.first_dm_at);
  const leads = runs.filter((r) => r.is_lead);
  const contact = runs.filter((r) => r.data?.email || r.data?.telefone);
  const sales = runs.filter((r) => r.sold);
  const revenue = sales.reduce((s, r) => s + Number(r.sale_value || 0), 0);
  const resp = dms.map((r) => (Date.parse(r.first_dm_at) - Date.parse(r.started_at)) / 1000).filter((x) => x >= 0);
  const avgResp = resp.length ? Math.round(resp.reduce((s, x) => s + x, 0) / resp.length) : 0;
  const days = [...Array(14)].map((_, i) => { const d = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); return { d, n: inter.filter((e) => e.created_at.slice(0, 10) === d).length }; });
  const maxD = Math.max(1, ...days.map((x) => x.n));
  const base = Math.max(1, inter.length || used);
  const funnel = [['Interações', inter.length || used], ['Usaram a palavra-chave', used], ['Receberam no Direct', dms.length], ['Viraram lead', leads.length], ['Deixaram e-mail ou telefone', contact.length], ['Compraram', sales.length]];
  const btns = evs.filter((e) => e.kind === 'botao').reduce((m, e) => { m[e.detail] = (m[e.detail] || 0) + 1; return m; }, {});
  const src = runs.reduce((m, r) => { m[r.source] = (m[r.source] || 0) + 1; return m; }, {});
  const human = runs.filter((r) => r.status === 'humano');
  const c = state.clients.find((x) => x.id === a.client_id);

  view().innerHTML = `
    <div class="page" style="padding-top:18px">
      <button class="linkish cl-back" id="rs-back">${I.back} Automações</button>
      <header class="au-res-h rise"><span class="ico" style="--ic:#ff6b5a">${I.spark}</span><div><h1>Resultados · ${esc(a.name)}</h1><small class="muted">${esc(clientName(a.client_id))}${c?.ig_username ? ' · @' + esc(c.ig_username) : ''} · últimos 30 dias · <span class="${a.active ? 'ok-t' : ''}">${a.active ? 'Ativa' : 'Pausada'}</span></small></div>
        <button class="btn btn-ghost btn-sm" id="rs-edit" style="width:auto;margin-left:auto">${I.pencil} Editar fluxo</button></header>
      <div class="cl-kpis">
        <div class="card kp"><small>Interações</small><b>${inter.length}</b><small>${new Set(runs.map((r) => r.igsid)).size} pessoas</small></div>
        <div class="card kp"><small>Direct enviados</small><b>${dms.length}</b><small>${used ? Math.round((dms.length / used) * 100) : 0}% de quem usou a palavra</small></div>
        <div class="card kp"><small>Leads</small><b>${leads.length}</b><small>${contact.length} com e-mail ou telefone</small></div>
        <div class="card kp"><small>Vendas</small><b>${sales.length}</b><small>${brl(revenue)}</small></div>
        <div class="card kp"><small>Resposta média</small><b>${avgResp}s</b><small>${dms.length} enviadas</small></div>
      </div>
      <div class="au-res-grid">
        <section class="card chart-card rise"><h3>Interações por dia <small>comentários e mensagens que chegaram</small></h3>
          <div class="au-bars">${days.map((x) => `<div class="b" title="${x.d.slice(8)}/${x.d.slice(5, 7)}: ${x.n}"><i style="height:${(x.n / maxD) * 100}%"></i><em>${x.d.slice(8)}</em></div>`).join('')}</div></section>
        <section class="card chart-card rise"><h3>Funil <small>da interação até a venda</small></h3>
          ${funnel.map(([l, v]) => `<div class="au-fn"><span>${l}</span><b>${v}</b><small>${Math.round((v / base) * 100)}%</small><div class="bar"><span class="f" style="width:${Math.min(100, (v / base) * 100)}%"></span></div></div>`).join('')}</section>
        <section class="card chart-card rise"><h3>Por resposta <small>botões tocados</small></h3>
          ${Object.keys(btns).length ? Object.entries(btns).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<div class="au-fn"><span>${esc(k)}</span><b>${v}</b><div class="bar"><span class="f" style="width:${(v / Math.max(...Object.values(btns))) * 100}%"></span></div></div>`).join('') : '<p class="muted" style="font-size:13px">Nenhum botão tocado ainda.</p>'}</section>
        <section class="card chart-card rise"><h3>De onde vieram</h3>
          ${[['comentario', 'Comentário em post'], ['direct', 'Direct']].map(([k, l]) => `<div class="au-fn"><span>${l}</span><b>${src[k] || 0}</b><small>${used ? Math.round(((src[k] || 0) / used) * 100) : 0}%</small><div class="bar"><span class="f" style="width:${used ? ((src[k] || 0) / used) * 100 : 0}%"></span></div></div>`).join('')}</section>
      </div>
      <div class="section-title"><h2>Para atender</h2><span>${human.length}</span></div>
      ${human.length ? `<div class="list">${human.slice(0, 15).map((r) => runRow(r)).join('')}</div>${human.length > 15 ? `<p class="muted" style="font-size:13px;margin-top:8px">+${human.length - 15} conversas para atender</p>` : ''}` : emptyBox('Ninguém esperando a equipe agora.')}
      <div class="section-title"><h2>Conversas</h2><span>${runs.length}</span></div>
      <div class="list" id="rs-runs">${runs.slice(0, 25).map((r) => runRow(r)).join('') || emptyBox('Nenhuma conversa ainda.')}</div>
    </div>`;
  $('#rs-back').onclick = () => viewAutomacoes();
  $('#rs-edit').onclick = () => builder(structuredClone(a));
  view().querySelector('.page').addEventListener('click', (e) => {
    const b = e.target.closest('[data-run]'); if (!b) return;
    saleSheet(runs.find((r) => r.id === b.dataset.run), () => resultados(id));
  });
}
const ST = { ativo: 'Em andamento', aguardando: 'Aguardando resposta', concluido: 'Concluída', humano: 'Para atender', erro: 'Erro' };
const runRow = (r) => `<button class="cl-task card" data-run="${r.id}">
  <span class="dot" style="background:${r.status === 'humano' ? 'var(--red)' : r.is_lead ? '#2fb37a' : 'var(--muted)'}"></span>
  <span class="info"><b>${r.username ? '@' + esc(r.username) : 'Pessoa ' + esc(r.igsid.slice(-4))}</b><small>${ST[r.status]} · ${r.source === 'direct' ? 'Direct' : 'comentário'} · ${ago(r.started_at)}${r.data?.telefone ? ' · ' + esc(r.data.telefone) : ''}${r.data?.email ? ' · ' + esc(r.data.email) : ''}</small></span>
  ${r.sold ? `<span class="ps-badge st-pub">Comprou ${brl(r.sale_value)}</span>` : r.is_lead ? '<span class="ps-badge st-cli">Lead</span>' : ''}</button>`;

function saleSheet(r, after) {
  openSheet(`
    <div class="sheet-head"><div><small class="muted">Conversa da automação</small><h2>${r.username ? '@' + esc(r.username) : 'Contato'}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="ob-a"><small>Situação</small><div>${ST[r.status]}${r.tags?.length ? ' · ' + r.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ') : ''}</div></div>
    ${Object.entries(r.data || {}).filter(([k]) => !k.startsWith('_')).map(([k, v]) => `<div class="ob-a"><small>${esc(SAVE_AS[k] || k)}</small><div>${esc(String(v))}</div></div>`).join('')}
    ${r.username ? `<a class="btn btn-white" style="margin:14px 0;text-decoration:none" href="https://ig.me/m/${encodeURIComponent(r.username)}" target="_blank" rel="noopener">${I.send} Abrir conversa no Instagram</a>` : ''}
    <div class="field"><label class="ag-ck"><input type="checkbox" id="sl-ok" ${r.sold ? 'checked' : ''}> Comprou</label></div>
    <div class="field"><label for="sl-v">Valor da venda (R$)</label><input class="input" id="sl-v" inputmode="decimal" value="${r.sale_value ?? ''}" placeholder="0,00"></div>
    <div class="actions"><button class="btn btn-red" id="sl-save">Salvar ${I.arrow}</button></div>`,
  (root, close) => {
    $('#sl-save', root).onclick = (e) => busy(e.currentTarget, async () => {
      const sold = $('#sl-ok', root).checked; const v = Number(String($('#sl-v', root).value).replace(/\./g, '').replace(',', '.')) || null;
      try { await api.markSale(r, sold, v); close(); toast(sold ? 'Venda registrada.' : 'Atualizado.'); after(); } catch (er) { toast(er.message); }
    });
  });
}

// ---------------------------------------------------------------------
// Automação rápida junto com o post (Nova tarefa, Editar e Confirmar agendamento)
// ---------------------------------------------------------------------
export async function postAutomation(rootId) {
  if (!rootId) return null;
  try { return (await api.automations()).find((a) => a.trigger?.task_root === rootId) || null; } catch { return null; }
}
export function quickAutoHtml(px, existing) {
  if (existing) {
    const waiting = !(existing.trigger?.posts || []).length;
    return `<div class="qa card" data-qa-existing="${existing.id}">
      <div class="qa-h">${I.bolt}<b>Automação deste post</b><span class="ps-badge ${waiting ? 'st-conf' : existing.active ? 'st-pub' : 'st-prod'}">${waiting ? 'Liga quando o post for publicado' : existing.active ? 'Ativa' : 'Pausada'}</span></div>
      <p class="muted">Palavra${(existing.trigger?.keywords || []).length > 1 ? 's' : ''}: ${(existing.trigger?.keywords || []).map((k) => `<span class="tag">${esc(k)}</span>`).join(' ') || '—'}</p>
      <button type="button" class="btn btn-ghost btn-sm" data-qa-open="${existing.id}">${I.pencil} Abrir automação</button></div>`;
  }
  return `<div class="qa card">
    <label class="ag-ck qa-on"><input type="checkbox" id="${px}-on"> ${I.bolt} <b>Criar automação neste post</b> <span class="muted">(comentou a palavra → recebe no Direct)</span></label>
    <div class="qa-body" id="${px}-body" hidden>
      <div class="field"><label for="${px}-kw">Palavras-chave (separe por vírgula)</label><input class="input" id="${px}-kw" placeholder="Ex.: EBOOK, QUERO, LINK"></div>
      <div class="field"><label for="${px}-msg">Mensagem no Direct</label><textarea class="input" id="${px}-msg" rows="3" maxlength="1000">Oi {usuario}! Aqui está o que você pediu: </textarea><small class="muted">{usuario} vira o @ da pessoa. Cole o link no fim.</small></div>
      <div class="field"><label for="${px}-rep">Resposta pública no comentário</label><input class="input" id="${px}-rep" value="Te mandei no direct! 📩" maxlength="300"></div>
      <label class="ag-ck"><input type="checkbox" id="${px}-follow"> Só enviar para quem segue o perfil (pede para seguir antes)</label>
      <div class="field" style="margin-top:10px"><label for="${px}-ask">Depois, pedir um contato?</label><select class="input" id="${px}-ask"><option value="">Não</option><option value="telefone">WhatsApp / telefone</option><option value="email">E-mail</option></select></div>
      <p class="muted qa-note">A automação fica aguardando e liga sozinha quando o CRM publicar este post. Depois dá para editar o fluxo completo em Social → Automações.</p>
    </div></div>`;
}
export function bindQuickAuto(root, px) {
  const on = root.querySelector(`#${px}-on`);
  if (on) on.onchange = () => { root.querySelector(`#${px}-body`).hidden = !on.checked; if (on.checked) root.querySelector(`#${px}-kw`).focus(); };
  root.querySelectorAll('[data-qa-open]').forEach((b) => { b.onclick = () => { root.closest('#sheet-root')?.querySelector('[data-close]')?.click(); state.autoEdit = b.dataset.qaOpen; state.tab = 'automacoes'; state.render(); }; });
}
// valida antes de salvar a tarefa; devolve { error } ou os dados (ou null se não marcou)
export function readQuickAuto(root, px) {
  const on = root.querySelector(`#${px}-on`);
  if (!on || !on.checked) return null;
  const v = (id) => root.querySelector(`#${px}-${id}`).value.trim();
  const keywords = v('kw').split(',').map((s) => s.trim()).filter(Boolean);
  if (!keywords.length) return { error: 'Escreva pelo menos uma palavra-chave para a automação.' };
  if (!v('msg')) return { error: 'Escreva a mensagem que vai no Direct.' };
  return { keywords, msg: v('msg'), rep: v('rep'), follow: root.querySelector(`#${px}-follow`).checked, ask: v('ask') };
}
export async function createQuickAuto(q, { rootId, clientId, title }) {
  const id = () => 'n' + Math.random().toString(36).slice(2, 8);
  const msg = { id: id(), type: 'mensagem', text: q.msg, buttons: [] };
  const nodes = [];
  if (q.follow) nodes.push({ id: id(), type: 'seguir', text: 'Para receber, é só seguir o perfil e tocar no botão 😉', button: 'Já segui', yes: msg.id, no: msg.id });
  nodes.push(msg);
  if (q.ask) nodes.push({ id: id(), type: 'pergunta', text: q.ask === 'email' ? 'Me passa seu melhor e-mail?' : 'Me passa seu WhatsApp com DDD?', save_as: q.ask }, { id: id(), type: 'humano', text: 'Anotado! Já já a equipe fala com você ✅' });
  else nodes.push({ id: id(), type: 'fim' });
  const a = await api.saveAutomation({
    client_id: clientId, name: `Post: ${title}`.slice(0, 120), active: false,
    trigger: { source: 'comentario', match: 'contem', keywords: q.keywords, public_replies: q.rep ? [q.rep] : [], posts: [], task_root: rootId, activate_on_publish: true },
    flow: { nodes }
  });
  api.igSubscribe(clientId).catch(() => {}); // já liga o recebimento da página do cliente
  return a;
}

// Jeremias IA: botão flutuante no canto inferior direito, chat rápido e menu completo com o histórico
import { api } from './api.js';
import { JEREMIAS_SVG } from './avatars.js';
import { I, state, $, esc, toast, feature, firstName, ROLES, face } from './ui.js';

export const AGENTS = {
  admin: 'Agente - Administração',
  gestora: 'Agente - Gestão de projetos',
  designer_editor: 'Agente - Designer / Editor',
  editor_filmmaker: 'Agente - Editor / Filmmaker',
  social_media: 'Agente - Social Media',
  trafego: 'Agente - Tráfego pago'
};
const SUGGEST = {
  admin: ['Resuma como está o time hoje', 'Quais clientes precisam de atenção?', 'Como mudo o acesso de uma função?'],
  gestora: ['Resuma as demandas do time hoje', 'Monte uma pauta de reunião com o cliente', 'O que está atrasado?'],
  designer_editor: ['O que tenho para hoje?', 'Ideias de capa para um Reels', 'Como envio a peça para revisão?'],
  editor_filmmaker: ['O que tenho para gravar e editar hoje?', 'Monte um roteiro de Reels de 30s', 'Checklist para uma gravação externa'],
  social_media: ['Crie uma legenda para um post de promoção', 'Explique as métricas do último relatório', 'Ideias de pauta para a semana'],
  trafego: ['Explique o custo por resultado', 'Quais contas estão com saldo baixo?', 'Sugira textos para um anúncio']
};
// funções criadas pelo administrador também ganham um agente (com o nome da função)
const agentName = (k) => AGENTS[k] || (ROLES[k] ? `Agente - ${ROLES[k]}` : null);
const allAgents = () => [...new Set([...Object.keys(AGENTS), ...Object.keys(ROLES).filter((k) => k !== 'pendente')])].filter(agentName);
const myAgents = () => (['admin', 'gestora'].includes(state.me.role) ? allAgents() : [state.me.role]).filter(agentName);
const defaultAgent = () => (agentName(state.me.role) && state.me.role !== 'pendente' ? state.me.role : 'admin');

// texto simples com **negrito**, listas e quebras de linha (sempre escapado)
function md(t) {
  const lines = esc(t).split('\n');
  let html = '', list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    const ul = l.match(/^\s*[-*•]\s+(.*)/), ol = l.match(/^\s*\d+[.)]\s+(.*)/), h = l.match(/^#{1,4}\s+(.*)/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { close(); html += `<${tag}>`; list = tag; }
      html += `<li>${inline((ul || ol)[1])}</li>`;
    } else {
      close();
      if (h) html += `<p class="h">${inline(h[1])}</p>`;
      else if (l.trim()) html += `<p>${inline(l)}</p>`;
    }
  }
  close();
  return html;
}

// ---------- painel de chat (usado no pop-up e no menu completo) ----------
function chatPane(root, opts) {
  const s = { chatId: opts.chatId || null, agent: opts.agent || defaultAgent(), msgs: [], sending: false };
  const agentSel = myAgents().length > 1
    ? `<select class="input jia-agent" aria-label="Agente">${myAgents().map((k) => `<option value="${k}" ${k === s.agent ? 'selected' : ''}>${agentName(k)}</option>`).join('')}</select>`
    : `<b class="jia-agent-name">${agentName(s.agent)}</b>`;
  root.innerHTML = `
    <div class="jia-msgs" aria-live="polite"></div>
    <div class="chat-prev jia-prev"></div>
    <form class="jia-form">
      <label class="icon-btn jia-att" title="Anexar imagem ou vídeo" aria-label="Anexar imagem ou vídeo">${I.clip}<input type="file" accept="image/*,video/*" multiple hidden></label>
      <label class="sr" for="${opts.id}-in">Mensagem para o Jeremias</label>
      <textarea class="input" id="${opts.id}-in" rows="1" maxlength="6000" placeholder="Pergunte ou peça um texto…"></textarea>
      <button class="btn btn-red" aria-label="Enviar">${I.send}</button>
    </form>`;
  const box = root.querySelector('.jia-msgs');
  const ta = root.querySelector('textarea');
  const draw = () => {
    if (!s.msgs.length) {
      const sug = SUGGEST[s.agent] || SUGGEST.admin;
      box.innerHTML = `<div class="jia-hello">
        <span class="jia-face">${JEREMIAS_SVG}</span>
        <b>Oi, ${esc(firstName(state.me.name))}! Eu sou o Jeremias.</b>
        <small>${opts.head ? '' : `${agentName(s.agent)} · `}Pergunto, resumo, explico métricas e escrevo textos usando os dados do CRM.</small>
        <div class="jia-sug">${sug.map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      </div>`;
    } else {
      box.innerHTML = s.msgs.map((m) => m.role === 'user'
        ? `<div class="jia-m me"><div class="jia-b">${(m.attachments || []).map((a) => a.mime?.startsWith('video/') ? `<video class="jia-media" src="${esc(a.url)}" controls playsinline preload="metadata"></video>` : `<a href="${esc(a.url)}" target="_blank" rel="noopener"><img class="jia-media" src="${esc(a.url)}" alt="${esc(a.name || 'imagem')}"></a>`).join('')}${esc(m.content).replace(/\n/g, '<br>')}</div></div>`
        : `<div class="jia-m ai"><span class="jia-av">${JEREMIAS_SVG}</span><div class="jia-b">${m.pending ? '<span class="jia-dots"><i></i><i></i><i></i></span>' : md(m.content)}
            ${m.pending || m.error ? '' : `<button type="button" class="jia-copy" data-copy="${esc(m.id || '')}" aria-label="Copiar resposta">${I.clip} Copiar</button>`}</div></div>`).join('');
    }
    box.scrollTop = box.scrollHeight;
  };
  const load = async () => {
    if (!s.chatId) { s.msgs = []; draw(); return; }
    try { s.msgs = await api.aiMessages(s.chatId); } catch (e) { toast(e.message); s.msgs = []; }
    draw();
  };
  let files = [];
  const prev = root.querySelector('.jia-prev');
  const drawPrev = () => { prev.innerHTML = files.map((f, i) => `<span class="cp">${f.type.startsWith('video/') ? `<video src="${f._u}" muted></video>` : `<img src="${f._u}" alt="">`}<button type="button" data-rm="${i}" aria-label="Remover">${I.x}</button></span>`).join(''); };
  root.querySelector('.jia-att input').onchange = (e) => {
    [...e.target.files].forEach((f) => {
      if (!/^(image|video)\//.test(f.type)) return toast('Envie só imagens ou vídeos.');
      if (f.size > 18 * 1024 * 1024) return toast(`${f.name}: máximo de 18 MB para o Jeremias analisar.`);
      if (files.length >= 4) return toast('Até 4 anexos por mensagem.');
      f._u = URL.createObjectURL(f); files.push(f);
    });
    e.target.value = ''; drawPrev(); ta.focus();
  };
  prev.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; files.splice(Number(b.dataset.rm), 1); drawPrev(); };
  const send = async (text) => {
    text = (text ?? ta.value).trim();
    if ((!text && !files.length) || s.sending) return;
    s.sending = true; ta.value = '';
    const queue = files; files = []; drawPrev();
    s.msgs.push({ role: 'user', content: text, attachments: queue.map((f) => ({ url: f._u, mime: f.type, name: f.name })) }, { role: 'model', pending: true, content: '' });
    draw();
    try {
      const attachments = [];
      for (const f of queue) attachments.push(await api.aiUpload(f));
      const r = await api.aiSend({ chat_id: s.chatId, agent: s.agent, message: text, attachments });
      const first = !s.chatId;
      s.chatId = r.chat_id;
      s.msgs[s.msgs.length - 1] = { id: `r${Date.now()}`, role: 'model', content: r.reply };
      if (first && opts.onNewChat) opts.onNewChat(r);
    } catch (e) {
      s.msgs[s.msgs.length - 1] = { role: 'model', error: true, content: `⚠️ ${e.message}` };
    }
    s.sending = false; draw();
  };
  root.querySelector('.jia-form').onsubmit = (e) => { e.preventDefault(); send(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  box.onclick = (e) => {
    const q = e.target.closest('[data-q]'); if (q) return send(q.dataset.q);
    const c = e.target.closest('.jia-copy');
    if (c) {
      const txt = c.parentElement.innerText.replace(/Copiar$/, '').trim();
      navigator.clipboard?.writeText(txt).then(() => toast('Resposta copiada.'), () => toast('Não deu para copiar.'));
    }
  };
  load();
  return {
    agentSel,
    setAgent(a) { s.agent = a; s.chatId = null; s.msgs = []; draw(); },
    open(id, agent) { s.chatId = id; if (agent) s.agent = agent; load(); },
    reset() { s.chatId = null; s.msgs = []; draw(); ta.focus(); },
    focus() { ta.focus(); },
    get chatId() { return s.chatId; },
    get agent() { return s.agent; }
  };
}

// ---------- botão flutuante + pop-up ----------
let fab = null, pop = null, popPane = null;
export function mountJeremias() {
  const on = state.me && feature('ia_jeremias');
  if (!on) { fab?.remove(); pop?.remove(); fab = pop = null; return; }
  if (fab && document.body.contains(fab)) { fab.hidden = state.tab === 'ia'; return; }
  fab = document.createElement('button');
  fab.className = 'jia-fab';
  fab.setAttribute('aria-label', 'Abrir o Jeremias IA');
  fab.title = 'Jeremias IA';
  fab.innerHTML = `<span class="jia-face">${JEREMIAS_SVG}</span><span class="jia-fab-t">${I.spark}<b>Jeremias IA</b></span>`;
  fab.onclick = () => (pop ? closePop() : openPop());
  document.body.appendChild(fab);
  fab.hidden = state.tab === 'ia';
}
function closePop() { pop?.remove(); pop = null; fab?.classList.remove('on'); }
function openPop() {
  pop = document.createElement('section');
  pop.className = 'jia-pop card';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Jeremias IA');
  pop.innerHTML = `<header class="jia-head"><span class="jia-face sm">${JEREMIAS_SVG}</span>
      <div class="jia-title"><small>Jeremias IA</small><span class="jia-agent-slot"></span></div>
      <button class="icon-btn" data-a="new" title="Nova conversa" aria-label="Nova conversa">${I.plus}</button>
      <button class="icon-btn" data-a="full" title="Abrir o menu da IA" aria-label="Abrir o menu da IA">${I.more}</button>
      <button class="icon-btn" data-a="close" aria-label="Fechar">${I.x}</button></header>
    <div class="jia-body"></div>`;
  document.body.appendChild(pop);
  fab.classList.add('on');
  popPane = chatPane(pop.querySelector('.jia-body'), { id: 'jp', head: true });
  pop.querySelector('.jia-agent-slot').innerHTML = popPane.agentSel;
  const sel = pop.querySelector('.jia-agent');
  if (sel) sel.onchange = () => popPane.setAgent(sel.value);
  pop.querySelector('.jia-head').onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closePop();
    if (a === 'new') popPane.reset();
    if (a === 'full') { const id = popPane.chatId, ag = popPane.agent; closePop(); state.iaOpen = { id, agent: ag }; state.tab = 'ia'; state.render(); }
  };
  pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
  setTimeout(() => popPane.focus(), 50);
}

// ---------- menu completo: conversas anteriores + chat ----------
export async function viewIA() {
  closePop();
  const view = document.getElementById('view');
  const agents = myAgents();
  let filter = 'todos';
  view.innerHTML = `
    <header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
      <div class="hello"><small>Assistente com os dados do CRM</small><h1>Jeremias IA</h1></div>
      <button class="icon-btn" id="ia-new" aria-label="Nova conversa" title="Nova conversa">${I.plus}</button></header>
    <div class="page ia-page">
      <aside class="ia-list card">
        ${agents.length > 1 ? `<select class="input" id="ia-filter" aria-label="Filtrar por agente"><option value="todos">Todos os agentes</option>${agents.map((k) => `<option value="${k}">${agentName(k)}</option>`).join('')}</select>` : ''}
        <div id="ia-chats" class="ia-chats"></div>
      </aside>
      <section class="ia-chat card">
        <header class="ia-chat-h"><span class="jia-face sm">${JEREMIAS_SVG}</span><div class="jia-title"><small>Conversando com</small><span id="ia-agent"></span></div></header>
        <div id="ia-pane" class="jia-body"></div>
      </section>
    </div>`;
  const start = state.iaOpen || {}; state.iaOpen = null;
  let chats = [];
  const pane = chatPane($('#ia-pane'), {
    id: 'ip', chatId: start.id, agent: start.agent,
    onNewChat: async () => { await loadChats(); }
  });
  const setAgentUI = () => {
    $('#ia-agent').innerHTML = pane.agentSel;
    const sel = $('#ia-agent .jia-agent');
    if (sel) { sel.value = pane.agent; sel.onchange = () => { pane.setAgent(sel.value); drawList(); }; }
  };
  setAgentUI();
  const drawList = () => {
    const list = chats.filter((c) => filter === 'todos' || c.agent === filter);
    $('#ia-chats').innerHTML = list.length ? list.map((c) => `
      <div class="ia-item ${c.id === pane.chatId ? 'on' : ''}">
        <button class="ia-open" data-open="${c.id}" data-agent="${c.agent}"><b>${esc(c.title)}</b><small>${esc(AGENTS[c.agent] || ROLES[c.agent] || '')} · ${new Date(c.updated_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</small></button>
        <button class="icon-btn" data-del="${c.id}" aria-label="Apagar conversa">${I.x}</button>
      </div>`).join('') : '<p class="muted" style="font-size:13px;padding:10px">Nenhuma conversa ainda. Comece pelo chat ao lado.</p>';
  };
  const loadChats = async () => { try { chats = await api.aiChats(); } catch (e) { toast(e.message); chats = []; } drawList(); };
  await loadChats();
  const f = $('#ia-filter'); if (f) f.onchange = () => { filter = f.value; drawList(); };
  $('#ia-new').onclick = () => { pane.reset(); drawList(); };
  $('#ia-chats').onclick = async (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { pane.open(o.dataset.open, o.dataset.agent); setAgentUI(); drawList(); return; }
    const d = e.target.closest('[data-del]');
    if (d && confirm('Apagar esta conversa?')) {
      try { await api.aiDeleteChat(d.dataset.del); if (pane.chatId === d.dataset.del) pane.reset(); await loadChats(); } catch (er) { toast(er.message); }
    }
  };
}

import { api, todayBR } from './api.js';
import { quickAutoHtml, bindQuickAuto, readQuickAuto, createQuickAuto, postAutomation } from './automacoes.js';
import {
  I, PRIOS, STATUS, STAGE, ROLES, FORMATS, state, isManager, isReviewer, person, clientName, $, esc, firstName,
  fmtShort, fmtPost, toLocalInput, fromLocalInput, isLate, ago, face, toast, openSheet, busy, clientColor, hhmm, feature, clientAvatar, rich, fmtBar
  , ownerOf, ownerFace
} from './ui.js';

const clientOf = (id) => state.clients.find((c) => c.id === id) || null;
// faixa de cor do cliente no topo do cartão
const ccStyle = (t) => { const c = clientColor(clientOf(t.client_id)); return c ? `--cc:${c};` : ''; };
const PUB = {
  fila: ['Na fila do Instagram', ''], processando: ['Publicando no Instagram…', ''], publicando: ['Publicando no Instagram…', ''],
  publicado: ['Publicado no Instagram', 'solid'], erro: ['Erro ao publicar', 'late']
};
export const pubTag = (t) => (t.publish_status && PUB[t.publish_status] ? `<span class="tag ${PUB[t.publish_status][1]}">${t.publish_status === 'publicado' ? I.check + ' ' : ''}${PUB[t.publish_status][0]}</span>` : '');

// ---------------------------------------------------------------------
// Cartão de tarefa (lista do dia)
// ---------------------------------------------------------------------
export function taskCard(t, { showWho = false, i = 0 } = {}) {
  const p = person(t.assigned_to);
  const late = isLate(t);
  const cl = clientName(t.client_id);
  const inFlow = !['a_fazer', 'em_producao', 'em_alteracao'].includes(t.stage);
  return `<button class="task card rise st-${t.status} ${t.client_id ? 'has-cc' : ''}" style="--i:${i};${ccStyle(t)}" data-id="${t.id}">
    <span class="chk">${t.status === 'finalizada' ? I.check : t.status === 'nao_realizada' ? I.x : ''}</span>
    <span class="body">
      <h3>${esc(t.title)}</h3>
      ${cl ? `<span class="client">${clientAvatar(clientOf(t.client_id), 18)}${esc(cl)}</span>` : ''}
      <span class="meta">
        <span class="tag p-${t.priority}">${PRIOS[t.priority]}</span>
        <span class="tag ${late ? 'late' : ''}">${late ? 'Atrasada · ' : 'Prazo '}${fmtShort(t.due_date)}</span>
        ${['incompleta', 'nao_realizada', 'em_alteracao'].includes(t.status) ? `<span class="tag ${t.status === 'em_alteracao' ? 'solid' : t.status === 'incompleta' ? 'p-alta' : 'late'}">${STATUS[t.status]}</span>` : ''}
        ${inFlow && t.status === 'finalizada' ? `<span class="tag stage">${STAGE[t.stage]}</span>` : ''}
        ${t.carried_from ? '<span class="tag carry">Do dia anterior</span>' : ''}
      </span>
      ${t.status === 'em_alteracao' && t.review_note ? `<p class="just alt">Ajuste pedido: ${esc(t.review_note)}</p>` : ''}
      ${t.justification && !['finalizada', 'em_alteracao'].includes(t.status) ? `<p class="just">${esc(t.justification)}</p>` : ''}
    </span>
    ${showWho ? `<span class="who">${face(p, 30)}</span>` : ''}
  </button>`;
}

// Cartão do fluxo de conteúdo
export function kCard(t, i = 0) {
  const p = ownerOf(t);
  const c = clientOf(t.client_id);
  const late = isLate(t) && t.stage !== 'concluido';
  return `<button class="kcard card rise ${t.client_id ? 'has-cc' : ''}" style="--i:${i};${ccStyle(t)}" data-id="${t.id}">
    <span class="top-row"><span class="kc-cl">${c ? clientAvatar(c, 20) : ''}<span class="cname">${c ? esc(c.name) : 'Sem cliente'}</span></span><span class="tag p-${t.priority}">${PRIOS[t.priority]}</span></span>
    <h4>${esc(t.title)}</h4>
    ${t.post_format || t.post_at ? `<span class="meta" style="margin-top:6px">${t.post_format ? `<span class="tag">${FORMATS[t.post_format]}</span>` : ''}${t.post_at ? `<span class="tag">${I.calendar}${fmtPost(t.post_at)}</span>` : ''}</span>` : ''}
    ${t.stage === 'agendamento' ? `<span class="meta" style="margin-top:6px">${t.scheduled_at ? (pubTag(t) || `<span class="tag solid">${I.check} Agendado</span>`) : '<span class="tag late">Aguardando confirmação</span>'}</span>` : ''}
    ${t.stage === 'concluido' && t.publish_status === 'publicado' ? `<span class="meta" style="margin-top:6px">${pubTag(t)}</span>` : ''}
    ${t.stage === 'em_alteracao' && t.review_note ? `<p class="note">${esc(t.review_note)}</p>` : ''}
    <span class="foot">${ownerFace(t, 22)}<span class="kc-who">${esc(firstName(p.name))}</span>${t.due_date ? `<span class="kc-due ${late ? 'late' : ''}" title="Prazo">${I.calendar}${fmtShort(t.due_date)}</span>` : ''}<span class="tag kc-ago" title="Nesta etapa há">${I.clock}${ago(t.stage_at)}</span>${state.unread?.[t.root_id || t.id] ? `<span class="kc-unread" title="Mensagens não lidas na conversa">${I.chat}${state.unread[t.root_id || t.id]}</span>` : ''}</span>
  </button>`;
}

// ---------------------------------------------------------------------
// Anexos
// ---------------------------------------------------------------------
async function attachmentsBlock(root, rootId, onLoad) {
  const box = $('#att', root);
  const draw = async () => {
    const list = await api.attachments(rootId).catch(() => []);
    if (onLoad) onLoad(list);
    box.innerHTML = list.length ? list.map((a) => `
      <div class="att-row" style="padding:0;border:0;background:none">
        <a href="${a.kind === 'link' ? esc(a.url) : '#'}" target="_blank" rel="noopener" data-file="${a.kind === 'file' ? esc(a.path) : ''}" style="flex:1">
          ${a.kind === 'link' ? I.link : /\.(png|jpe?g|gif|webp|heic)$/i.test(a.name) ? I.image : I.file}<span>${esc(a.name)}</span></a>
        ${isManager() || a.created_by === state.me.id ? `<button class="x" data-del="${a.id}" aria-label="Remover anexo">${I.x}</button>` : ''}
      </div>`).join('') : '<p class="muted" style="font-size:13px">Nenhum anexo ainda.</p>';
  };
  await draw();
  box.onclick = async (e) => {
    const f = e.target.closest('[data-file]');
    if (f && f.dataset.file) {
      e.preventDefault();
      const w = window.open('', '_blank');
      try { const url = await api.fileUrl(f.dataset.file); if (w) w.location = url; else location.href = url; } catch (er) { w && w.close(); toast(er.message); }
    }
    const d = e.target.closest('[data-del]');
    if (d && confirm('Remover este anexo?')) { await api.deleteAttachment(d.dataset.del); draw(); }
  };
  $('#att-link', root).onclick = () => {
    const url = prompt('Cole o link (Drive, Figma, Canva…):');
    if (!url) return;
    const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    api.addLink(rootId, full.trim(), '').then(draw).catch((er) => toast(er.message));
  };
  $('#att-file-in', root).onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const file of files) {
      if (file.size > 150 * 1024 * 1024) { toast(`${file.name} passa de 150 MB.`); continue; }
      toast(`Enviando ${file.name}…`);
      let last = -1;
      try { await api.addFile(rootId, file, (p) => { const n = Math.floor(p * 10); if (n !== last && file.size > 6e6) { last = n; toast(`Enviando ${file.name}… ${Math.round(p * 100)}%`); } }); toast(`${file.name} enviado.`); } catch (er) { toast(er.message); }
    }
    draw();
  };
}
const attachmentsHtml = () => `
  <div class="field"><label>Anexos</label>
    <div class="att" id="att"></div>
    <div class="att-add">
      <button type="button" class="btn btn-ghost btn-sm" id="att-link" style="width:100%">${I.link} Link</button>
      <label class="btn btn-ghost btn-sm" style="width:100%;cursor:pointer">${I.clip} Imagem ou arquivo
        <input type="file" id="att-file-in" class="sr" multiple accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.txt"></label>
    </div>
  </div>`;

// ---------------------------------------------------------------------
// Link temporário para o cliente aprovar
// ---------------------------------------------------------------------
export const approvalUrl = (token) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}aprovacao.html?t=${token}${api.demo ? '&demo' : ''}`;

async function approvalBlock(root, t) {
  const box = $('#appr', root);
  const draw = (l) => {
    const valid = l && !l.used_at && new Date(l.expires_at) > new Date();
    const url = valid ? approvalUrl(l.token) : '';
    const days = valid ? Math.max(1, Math.ceil((new Date(l.expires_at) - Date.now()) / 86400e3)) : 0;
    const cl = clientName(t.client_id);
    const msg = `Olá! Segue o conteúdo "${t.title}" para sua aprovação: ${url}`;
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${I.link} Link de aprovação do cliente</b>${valid ? `<span class="tag solid">expira em ${days} dia${days > 1 ? 's' : ''}</span>` : ''}</div>
      ${valid ? `<p class="muted" style="font-size:13px;margin:8px 0 10px;line-height:1.45">Envie para ${cl ? esc(cl) : 'o cliente'}. Ele vê o conteúdo e responde <b>Aprovado</b> ou <b>Alteração</b>, sem precisar de cadastro.</p>
        <input class="input" readonly value="${esc(url)}" id="appr-url" style="font-size:13px;height:44px">
        <div class="att-add" style="grid-template-columns:1fr 1fr 1fr">
          <button class="btn btn-white btn-sm" id="appr-copy" style="width:100%">Copiar</button>
          <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">WhatsApp</a>
          <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="${esc(url)}">Abrir</a>
        </div>`
      : `<p class="muted" style="font-size:13px;margin:8px 0 10px">${l?.used_at ? 'O cliente já respondeu este link.' : 'O link expirou ou ainda não foi criado.'}</p>`}
      <button class="btn btn-ghost btn-sm" id="appr-new" style="width:100%;margin-top:6px">Gerar novo link</button>`;
    const cp = $('#appr-copy', box);
    if (cp) cp.onclick = async () => {
      try { await navigator.clipboard.writeText(url); } catch { $('#appr-url', box).select(); document.execCommand('copy'); }
      toast('Link copiado!');
    };
    $('#appr-new', box).onclick = (e) => busy(e.currentTarget, async () => {
      try { await api.newApprovalLink(t.id); draw(await api.approvalLink(t.root_id || t.id)); toast('Novo link gerado. O anterior deixou de funcionar.'); }
      catch (er) { toast(er.message); }
    });
  };
  try { draw(await api.approvalLink(t.root_id || t.id)); } catch (er) { box.innerHTML = `<p class="err">${esc(er.message)}</p>`; }
}

// ---------------------------------------------------------------------
// Detalhe da tarefa: status do dia + ações do fluxo + anexos
// ---------------------------------------------------------------------
export function taskSheet(t, onDone, opts = {}) {
  const done = onDone || (() => state.render());
  const mine = t.assigned_to === state.me.id;
  const canEdit = isManager() || isReviewer() || mine;
  const canDelete = isManager() || t.created_by === state.me.id;
  const rev = isReviewer();
  const p = person(t.assigned_to);
  const cl = clientName(t.client_id);
  const flowIdx = ['revisao_interna', 'revisao_cliente', 'agendamento', 'concluido'].indexOf(t.stage);
  const flowActions = {
    revisao_interna: [['aprovar', 'Aprovar e enviar ao cliente', 'btn-red'], ['alterar', 'Pedir alteração', 'btn-ghost']],
    revisao_cliente: [['aprovar', 'Cliente aprovou', 'btn-red'], ['alterar', 'Cliente pediu alteração', 'btn-ghost']],
  }[t.stage] || [];
  const cli = clientOf(t.client_id);
  const fmtSel = t.post_format || '';
  const pubInfo = t.post_format || t.post_at || t.caption ? `
    <div class="pub card">
      <div class="pub-h"><b>${I.insta} Publicação</b>${cli?.instagram ? `<span class="muted">@${esc(cli.instagram)}</span>` : ''}</div>
      <div class="meta">${t.post_format ? `<span class="tag">${FORMATS[t.post_format]}</span>` : ''}${t.post_at ? `<span class="tag">${I.calendar}${fmtPost(t.post_at)}</span>` : ''}${t.scheduled_at ? `<span class="tag solid">${I.check} Agendado</span>` : ''}</div>
      ${t.caption ? `<p class="pub-cap">${esc(t.caption)}</p>` : ''}
    </div>` : '';
  const doneBlock = t.stage === 'concluido' && t.ig_permalink ? `
    <div class="pub card glow"><div class="pub-h"><b>${I.check} Publicado no Instagram</b><span class="muted">${t.published_at ? fmtPost(t.published_at) : ''}</span></div>
      <a class="btn btn-white btn-sm" style="width:100%;margin-top:12px;text-decoration:none" href="${esc(t.ig_permalink)}" target="_blank" rel="noopener">Ver post no Instagram ${I.arrow}</a></div>` : '';
  const schedBlock = rev && t.stage === 'agendamento' ? (t.scheduled_at ? `
    <div class="pub card glow" id="sched">
      <div class="pub-h"><b>${I.check} Agendamento confirmado</b><span class="muted">por ${esc(firstName(person(t.scheduled_by).name))}</span></div>
      <p style="margin-top:8px;line-height:1.5">${FORMATS[t.post_format] || 'Post'} para <b>${fmtPost(t.post_at)}</b>${cli?.ig_username || cli?.instagram ? ` no <b>@${esc(cli.ig_username || cli.instagram)}</b>` : ''}.</p>
      <div class="meta">${pubTag(t)}</div>
      ${t.publish_status === 'erro' ? `<p class="just" style="margin-top:10px;line-height:1.45">${esc(t.publish_error)}</p>` : ''}
      ${t.publish_status === 'fila' ? `<p class="muted" style="font-size:13px;margin-top:8px;line-height:1.45">O CRM publica sozinho no horário marcado (confere a cada 5 minutos).</p>` : ''}
      ${!t.publish_status ? `<p class="muted" style="font-size:13px;margin-top:8px;line-height:1.45">${cli?.ig_user_id ? '' : 'Este cliente ainda não tem Instagram vinculado para publicação automática (Equipe → Clientes). Publique manualmente e marque como postado.'}</p>` : ''}
      ${t.caption ? `<p class="pub-cap">${esc(t.caption)}</p>` : ''}
      <div class="err" id="sc-err"></div>
      <div class="actions" style="margin-top:10px">
        ${feature('publicacao_auto') && cli?.ig_user_id && t.publish_status !== 'publicando' ? `<button class="btn btn-red" id="pubnow">${t.publish_status === 'erro' ? 'Tentar publicar de novo' : 'Publicar agora'} ${I.arrow}</button>` : ''}
        <button class="btn ${cli?.ig_user_id ? 'btn-ghost' : 'btn-red'}" id="posted">Marcar como postado manualmente</button>
        <button class="btn btn-ghost" id="unsched">Editar agendamento</button>
      </div>
    </div>` : `
    <div class="pub card glow" id="sched">
      <div class="pub-h"><b>${I.calendar} Confirmar agendamento nas redes</b></div>
      <p class="muted" style="font-size:13px;margin:6px 0 12px;line-height:1.45">O cliente aprovou. Confira os dados e confirme para agendar ${cli?.instagram ? `no <b style="color:var(--white)">@${esc(cli.instagram)}</b>` : 'no Instagram do cliente'}.</p>
      ${cli && !cli.instagram ? `<p class="just" style="margin-bottom:12px">Este cliente ainda não tem o @ do Instagram. Cadastre em Equipe → Clientes.</p>` : ''}
      <div class="field"><label>Formato</label><div class="seg" id="sc-fmt">${Object.entries(FORMATS).map(([k, v]) => `<button type="button" data-v="${k}" class="${fmtSel === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="field"><label for="sc-at">Data e hora da postagem</label><input class="input" type="datetime-local" id="sc-at" value="${toLocalInput(t.post_at)}"></div>
      <div class="field"><label for="sc-cap">Legenda</label><textarea class="input" id="sc-cap" rows="5" maxlength="2200">${esc(t.caption || '')}</textarea></div>
      <div id="sc-qa" style="margin-bottom:12px"></div>
      <div class="err" id="sc-err"></div>
      <div class="actions" style="margin-top:4px"><button class="btn btn-red" id="sc-ok">Confirmar agendamento ${I.arrow}</button></div>
    </div>`) : '';

  const rootId = t.root_id || t.id;
  const STAGE_OPTS = ['a_fazer', 'em_producao', 'revisao_interna', 'em_alteracao', 'revisao_cliente', 'agendamento', 'concluido'];
  const tab0 = (rev && ['revisao_interna', 'revisao_cliente'].includes(t.stage)) ? 'aprovacao' : 'detalhes';
  const TABS = [['detalhes', 'Detalhes', I.info], ['midias', 'Mídias', I.image], ['checklist', 'Checklist', I.check], ['aprovacao', 'Aprovação', I.send], ['conversa', 'Conversa', I.chat]];
  openSheet(`
    <div class="sheet-head ts-head"><div style="min-width:0"><small class="muted ts-client">${cl ? esc(cl) : 'Sem cliente'}</small><h2>${esc(t.title)}</h2></div>
      <div class="ts-head-a">${canEdit ? `<button class="icon-btn" id="edit2" aria-label="Editar tarefa" title="Editar tarefa">${I.pencil}</button>` : ''}<button class="icon-btn" id="dup" aria-label="Duplicar tarefa" title="Duplicar tarefa">${I.copy}</button>${canDelete ? `<button class="icon-btn" id="del" aria-label="Excluir tarefa" title="Excluir tarefa">${I.trash || I.x}</button>` : ''}<button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div></div>
    <div class="ts-stage"><label for="ts-st">Etapa</label>
      ${rev ? `<select class="input" id="ts-st">${STAGE_OPTS.map((k) => `<option value="${k}" ${t.stage === k ? 'selected' : ''}>${STAGE[k]}</option>`).join('')}</select>` : `<span class="tag">${STAGE[t.stage]}</span>`}
      <div class="stage-steps" title="Etapa do fluxo">${[0, 1, 2, 3].map((k) => `<i class="${k < flowIdx ? 'on' : k === flowIdx ? 'cur' : ''}"></i>`).join('')}</div></div>
    <nav class="ts-tabs" role="tablist">${TABS.map(([k, l, ic]) => `<button type="button" role="tab" data-tab-t="${k}" aria-selected="${k === tab0}" class="${k === tab0 ? 'on' : ''}">${ic}<span>${l}</span><i class="n" id="tn-${k}"></i></button>`).join('')}</nav>

    <section class="ts-pane" data-pane="detalhes" ${tab0 === 'detalhes' ? '' : 'hidden'}>
      <div class="meta" style="margin:0 0 14px">
        <span class="tag p-${t.priority}">${PRIOS[t.priority]}</span>
        <span class="tag">Dia ${fmtShort(t.task_date)}</span>
        <span class="tag ${isLate(t) ? 'late' : ''}">Prazo ${fmtShort(t.due_date)}</span>
        ${t.carried_from ? '<span class="tag carry">Do dia anterior</span>' : ''}
      </div>
      ${t.description ? `<p class="ts-desc">${rich(t.description)}</p>` : ''}
      ${t.review_note && ['em_alteracao'].includes(t.stage) ? `<p class="just alt" style="border-left:2px solid var(--white);padding-left:10px;margin-bottom:16px;line-height:1.5"><b>Ajuste pedido:</b> ${esc(t.review_note)}</p>` : ''}
      ${(() => { const o = ownerOf(t); const prod = o.team || o.id !== t.assigned_to;
        return `<div class="person card" style="margin-bottom:${prod ? 8 : 16}px">${ownerFace(t, 36)}<span class="info"><b>${esc(o.name)}${o.id && o.id === state.me.id ? ' (você)' : ''}</b><small>Responsável agora · ${o.team ? 'Social media, gestão e admin' : ROLES[o.role] || ''}</small></span></div>
        ${prod ? `<div class="person card" style="margin-bottom:16px;opacity:.85">${face(p, 28)}<span class="info"><b>${esc(p.name)}${mine ? ' (você)' : ''}</b><small>Produzido por · ${ROLES[p.role] || ''}</small></span></div>` : ''}`; })()}
      ${doneBlock}${schedBlock || pubInfo}
      ${rev && (t.post_format || t.post_at) ? '<div id="ts-auto" style="margin-bottom:14px"></div>' : ''}
      ${(mine || rev) && ['a_fazer', 'em_producao'].includes(t.stage) ? `<div class="actions" style="margin:0 0 10px"><button class="btn ${t.stage === 'a_fazer' ? 'btn-white' : 'btn-ghost'}" id="prod">${t.stage === 'a_fazer' ? `${I.arrow} Iniciar produção` : 'Voltar para A fazer'}</button></div>` : ''}
      ${(mine || rev || isManager()) && ['a_fazer', 'em_producao', 'em_alteracao'].includes(t.stage) ? `<div class="actions" style="margin:0 0 14px"><button class="btn btn-red" id="send-rev">${I.send} Enviar para revisão interna</button></div>` : ''}
      ${canEdit ? `<div class="actions"><button class="btn btn-ghost" id="edit">${I.pencil} Editar tarefa</button></div>` : ''}
    </section>

    <section class="ts-pane" data-pane="midias" ${tab0 === 'midias' ? '' : 'hidden'}>
      <div class="ts-gallery" id="gal"></div>
      ${attachmentsHtml()}
    </section>

    <section class="ts-pane" data-pane="checklist" hidden>
      <div class="ck-prog"><span id="ck-pct">0%</span><div class="bar"><span class="f" id="ck-bar" style="width:0"></span></div></div>
      <div class="ck-list" id="ck-list"></div>
      <form class="ck-add" id="ck-f"><label class="sr" for="ck-t">Novo item</label><input class="input" id="ck-t" maxlength="300" placeholder="Adicionar item (ex.: revisar ortografia)"><button class="btn btn-white" aria-label="Adicionar">${I.plus}</button></form>
    </section>

    <section class="ts-pane" data-pane="aprovacao" ${tab0 === 'aprovacao' ? '' : 'hidden'}>
      ${rev && t.stage === 'revisao_interna' ? `<div class="ap-box warn"><b>${I.check} Check interno</b><p>Aguardando validação da equipe. Depois de aprovada, vai para o cliente aprovar pelo link.</p></div>` : ''}
      ${rev && t.stage === 'revisao_cliente' ? `<div class="ap-box info"><b>${I.send} Com o cliente</b><p>O cliente vê o conteúdo, a mídia atual e a legenda pelo link e responde aprovado ou alteração.</p></div>` : ''}
      ${rev && flowActions.length ? `
      <div class="field hidden" id="nf"><label for="note">O que precisa mudar? <span class="red">*</span></label>
        <textarea class="input" id="note" placeholder="Comentário (obrigatório para devolver)"></textarea></div>
      <div class="err" id="fl-err"></div>
      <div class="actions" style="margin-top:4px" id="fl">${flowActions.map(([a, l, c]) => `<button class="btn ${c}" data-a="${a}">${l}${a === 'aprovar' ? ' ' + I.arrow : ''}</button>`).join('')}</div>` : ''}
      ${rev && t.stage === 'revisao_cliente' ? `<div class="appr card glow" id="appr"><p class="muted" style="font-size:13px">Carregando link do cliente…</p></div>` : ''}
      ${!rev || !['revisao_interna', 'revisao_cliente'].includes(t.stage) ? `<div class="ap-box"><p>${['a_fazer', 'em_producao', 'em_alteracao'].includes(t.stage) ? 'Quando a peça for enviada para a revisão interna, ela conta como finalizada e depois vai para o cliente aprovar.' : t.stage === 'agendamento' ? 'Aprovado pelo cliente. Agora é confirmar o agendamento na aba Detalhes.' : t.stage === 'concluido' ? 'Conteúdo aprovado e concluído.' : 'Acompanhe aqui as rodadas de aprovação.'}</p></div>` : ''}
      <div class="section-title"><h2>Rodadas de aprovação</h2></div>
      <div id="rounds"><p class="muted" style="font-size:13px">Carregando…</p></div>
      <div class="section-title"><h2>Histórico de etapas</h2></div>
      <div id="slog"><p class="muted" style="font-size:13px">Carregando…</p></div>
    </section>

    <section class="ts-pane" data-pane="conversa" data-root="${rootId}" hidden>
      <div class="cmts" id="cmts"><p class="muted" style="font-size:13px">Carregando…</p></div>
      <span id="cm-n" hidden></span>
      <form class="cm-form" id="cm-f"><label class="sr" for="cm-t">Comentário</label>
        <textarea class="input" id="cm-t" rows="2" maxlength="4000" placeholder="Escreva um comentário para a equipe…"></textarea>
        <button class="btn btn-red" aria-label="Enviar comentário">${I.send}</button></form>
    </section>`,
  (root, close) => {
    attachmentsBlock(root, rootId, (list) => {
      $('#tn-midias', root).textContent = list.length || '';
      const imgs = list.filter((x) => x.kind === 'file' && /\.(png|jpe?g|gif|webp)$/i.test(x.name || x.path));
      Promise.all(imgs.map((x) => api.fileUrl(x.path).catch(() => ''))).then((urls) => {
        $('#gal', root).innerHTML = urls.filter(Boolean).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="" loading="lazy"></a>`).join('');
      });
    });
    root.querySelector('.ts-tabs').onclick = (e) => {
      const b = e.target.closest('[data-tab-t]'); if (!b) return;
      root.querySelectorAll('.ts-tabs button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
      root.querySelectorAll('.ts-pane').forEach((x) => { x.hidden = x.dataset.pane !== b.dataset.tabT; });
      if (b.dataset.tabT === 'conversa') { const c = $('#cmts', root); c.scrollTop = c.scrollHeight; markRead(); }
    };
    // mensagens não lidas da conversa
    const markRead = () => {
      $('#tn-conversa', root).textContent = ''; $('#tn-conversa', root).classList.remove('unread');
      if (state.unread?.[rootId]) { state.unread[rootId] = 0; window.dispatchEvent(new CustomEvent('elvt:unread')); }
      api.markCommentsRead?.(rootId).catch(() => {});
    };
    root.__markRead = markRead;
    const un = state.unread?.[rootId] || 0;
    if (un) { const tn = $('#tn-conversa', root); tn.textContent = un; tn.classList.add('unread'); }
    // atualiza a tarefa aberta sem fechá-la: refaz o conteúdo na mesma aba e atualiza a lista atrás
    const reopen = (nt) => {
      const tab = root.querySelector('[data-tab-t].on')?.dataset.tabT;
      document.body.classList.add('sheet-instant');
      close(); done();
      taskSheet(nt, onDone);
      setTimeout(() => {
        if (tab) document.querySelector(`#sheet-root [data-tab-t="${tab}"]`)?.click();
        document.body.classList.remove('sheet-instant');
      }, 30);
    };
    const prodBtn = $('#prod', root);
    if (prodBtn) prodBtn.onclick = (e) => busy(e.currentTarget, async () => {
      const to = t.stage === 'a_fazer' ? 'em_producao' : 'a_fazer';
      try { await api.startTask(t.id, to === 'em_producao'); toast(`Movida para ${STAGE[to]}.`); reopen({ ...t, stage: to, stage_at: new Date().toISOString() }); }
      catch (er) { toast(er.message); }
    });
    const st = $('#ts-st', root);
    if (st) st.onchange = async () => {
      const to = st.value;
      if (to === t.stage) return;
      if (!(await confirmJump(t, to))) { st.value = t.stage; return; }
      st.disabled = true;
      let note = '';
      if (to === 'em_alteracao') {
        note = (prompt('O que precisa mudar? (opcional)') ?? null);
        if (note === null) { st.value = t.stage; st.disabled = false; return; }
      }
      try {
        if (['a_fazer', 'em_producao'].includes(to) && ['a_fazer', 'em_producao'].includes(t.stage)) await api.startTask(t.id, to === 'em_producao');
        else await api.review(t.id, 'mover', note.trim(), to);
        toast(`Movida para ${STAGE[to]}.`);
        reopen({ ...t, stage: to, stage_at: new Date().toISOString() });
      } catch (er) { toast(er.message); st.value = t.stage; st.disabled = false; }
    };
    checklistBlock(root, rootId);
    roundsBlock(root, rootId);
    stageLogBlock(root, rootId);
    if (opts.tab) root.querySelector(`[data-tab-t="${opts.tab}"]`)?.click();
    if ($('#appr', root)) approvalBlock(root, t);
    const unsubComments = commentsBlock(root, rootId);
    const fmt = $('#sc-fmt', root); let scFmt = fmtSel;
    if (fmt) fmt.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; scFmt = b.dataset.v; fmt.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    const scQa = $('#sc-qa', root);
    if (scQa) postAutomation(rootId).then((ex) => { scQa.innerHTML = quickAutoHtml('sca', ex); bindQuickAuto(root, 'sca'); });
    const autoBox = $('#ts-auto', root);
    if (autoBox) postAutomation(rootId).then((ex) => { if (ex) { autoBox.innerHTML = quickAutoHtml('tsa', ex); bindQuickAuto(root, 'tsa'); } });
    const scOk = $('#sc-ok', root);
    if (scOk) scOk.onclick = () => {
      const qa = scQa ? readQuickAuto(root, 'sca') : null;
      if (qa?.error) return ($('#sc-err', root).textContent = qa.error);
      if (qa && !t.client_id) return ($('#sc-err', root).textContent = 'Esta tarefa não tem cliente: não dá para criar a automação.');
      const at = $('#sc-at', root).value;
      if (!scFmt) return ($('#sc-err', root).textContent = 'Escolha o formato.');
      if (!at) return ($('#sc-err', root).textContent = 'Informe a data e a hora da postagem.');
      busy(scOk, async () => {
        try {
          await api.confirmSchedule(t.id, fromLocalInput(at), $('#sc-cap', root).value.trim(), scFmt);
          if (qa) await createQuickAuto(qa, { rootId, clientId: t.client_id, title: t.title }).catch((er) => toast(`Agendado, mas a automação não foi criada: ${er.message}`));
          close();
          toast(cli?.ig_user_id ? `Na fila: publica sozinho em ${fmtPost(fromLocalInput(at))}.` : `Agendamento confirmado para ${fmtPost(fromLocalInput(at))}.`); done();
        }
        catch (er) { $('#sc-err', root).textContent = er.message; }
      });
    };
    const pubnow = $('#pubnow', root);
    if (pubnow) pubnow.onclick = () => {
      if (!confirm('Publicar este post agora no Instagram do cliente?')) return;
      busy(pubnow, async () => {
        try {
          const r = await api.publishNow(t.id);
          const res = r?.results?.[0];
          close();
          if (res?.resultado === 'erro') toast('Não foi possível publicar: ' + res.erro);
          else if (res?.resultado === 'aguardando') toast('O Instagram está processando o vídeo. Publica em alguns minutos.');
          else toast('Publicado no Instagram!');
          done();
        } catch (er) { $('#sc-err', root).textContent = er.message; }
      });
    };
    const posted = $('#posted', root);
    if (posted) posted.onclick = () => busy(posted, async () => {
      try { await api.review(t.id, 'aprovar'); close(); toast('Postado! Conteúdo concluído.'); done(); } catch (er) { $('#sc-err', root).textContent = er.message; }
    });
    const uns = $('#unsched', root);
    if (uns) uns.onclick = () => busy(uns, async () => {
      try { await api.unconfirmSchedule(t.id); close(); taskSheet({ ...t, scheduled_at: null, scheduled_by: null }, onDone); } catch (er) { $('#sc-err', root).textContent = er.message; }
    });
    const sendRev = $('#send-rev', root);
    if (sendRev) sendRev.onclick = (e) => busy(e.currentTarget, async () => {
      try {
        await api.sendToReview(t.id);
        toast('Boa! Foi para a revisão interna.');
        reopen({ ...t, stage: 'revisao_interna', status: 'finalizada', stage_at: new Date().toISOString() });
      } catch (er) { toast(er.message); }
    });
    const fl = $('#fl', root);
    if (fl) {
      let asking = false;
      fl.onclick = (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        const a = b.dataset.a;
        if (a === 'alterar' && !asking) {
          asking = true; $('#nf', root).classList.remove('hidden'); $('#note', root).focus();
          b.textContent = 'Enviar pedido de alteração'; b.classList.replace('btn-ghost', 'btn-white'); return;
        }
        const note = a === 'alterar' ? $('#note', root).value.trim() : '';
        if (a === 'alterar' && !note) return ($('#fl-err', root).textContent = 'Descreva o ajuste.');
        if (a === 'aprovar' && t.stage === 'revisao_cliente' && !confirm(`Confirmar que o CLIENTE APROVOU "${t.title}"?\n\nUse isto só se o cliente aprovou fora do link (WhatsApp, reunião...).`)) return;
        busy(b, async () => {
          try {
            await api.review(t.id, a, note);
            close();
            toast(a === 'alterar' ? `Voltou para ${firstName(p.name)} com o pedido de ajuste.` : t.stage === 'agendamento' ? 'Postado! Conteúdo concluído.' : 'Aprovado. Próxima etapa!');
            done();
          } catch (er) { $('#fl-err', root).textContent = er.message; }
        });
      };
    }
    const ed = $('#edit', root); if (ed) ed.onclick = () => { close(); newTaskSheet(t, (saved) => { done(); if (saved) setTimeout(() => taskSheet({ ...t, ...saved }, done), 250); }); };
    const ed2 = $('#edit2', root); if (ed2) ed2.onclick = () => ed.click();
    $('#dup', root).onclick = (ev) => busy(ev.currentTarget, async () => {
      try {
        const n = await api.duplicateTask(t);
        close(); toast('Tarefa duplicada! A cópia está em "A fazer".'); done();
        setTimeout(() => taskSheet(n, done), 350);
      } catch (er) { toast(er.message); }
    });
    const dl = $('#del', root); if (dl) dl.onclick = async () => {
      if (!confirm('Excluir esta tarefa? Ela sai de todas as etapas e dias, junto com anexos e comentários.')) return;
      try { await api.deleteTask(t.id); close(); toast('Tarefa excluída.'); done(); } catch (er) { toast(er.message); }
    };
    return unsubComments;
  }, { modes: true });
}

// ---------------------------------------------------------------------
// Checklist da tarefa
// ---------------------------------------------------------------------
function checklistBlock(root, rootId) {
  let items = [];
  const draw = () => {
    const done = items.filter((x) => x.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    $('#ck-pct', root).textContent = items.length ? `${done}/${items.length} · ${pct}%` : 'Sem itens';
    $('#ck-bar', root).style.width = `${pct}%`;
    $('#tn-checklist', root).textContent = items.length ? `${done}/${items.length}` : '';
    $('#ck-list', root).innerHTML = items.map((x) => `<label class="ck-item ${x.done ? 'done' : ''}">
      <input type="checkbox" data-ck="${x.id}" ${x.done ? 'checked' : ''}><span class="box" aria-hidden="true"></span><span class="txt">${esc(x.text)}</span>
      <button type="button" class="x" data-rm="${x.id}" aria-label="Remover item">${I.x}</button></label>`).join('') || '<p class="muted" style="font-size:13px">Monte a lista do que precisa ser feito nesta peça.</p>';
  };
  api.checklist(rootId).then((l) => { items = l; draw(); }).catch(() => { items = []; draw(); });
  $('#ck-list', root).onchange = async (e) => {
    const id = e.target.dataset.ck; if (!id) return;
    const it = items.find((x) => x.id === id);
    try { Object.assign(it, await api.setCheck(id, e.target.checked)); } catch (er) { toast(er.message); }
    draw();
  };
  $('#ck-list', root).onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    e.preventDefault();
    if (!confirm('Remover este item do checklist?')) return;
    try { await api.deleteCheck(b.dataset.rm); items = items.filter((x) => x.id !== b.dataset.rm); draw(); } catch (er) { toast(er.message); }
  };
  $('#ck-f', root).onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('#ck-t', root); const text = inp.value.trim(); if (!text) return;
    inp.value = '';
    try { items.push(await api.addCheck(rootId, text, items.length)); draw(); } catch (er) { toast(er.message); inp.value = text; }
  };
}

// Pular a aprovação do cliente só com confirmação (evita "aprovar sozinho" por engano)
export function confirmJump(t, to) {
  const after = ['agendamento', 'concluido'];
  if (!after.includes(to) || after.includes(t.stage)) return Promise.resolve(true);
  const msg = t.stage === 'revisao_cliente'
    ? `Confirmar que o CLIENTE APROVOU "${t.title}"?\n\nA peça vai para ${STAGE[to]} sem passar pelo link de aprovação.`
    : `"${t.title}" ainda não foi aprovada pelo cliente.\n\nMover mesmo assim para ${STAGE[to]}?`;
  return Promise.resolve(confirm(msg));
}

// histórico de etapas: quem mudou, quando e por onde (equipe, link do cliente, virada do dia)
const VIA = { cliente: 'pelo link do cliente', virada: 'na virada do dia', sistema: 'automático', equipe: '' };
async function stageLogBlock(root, rootId) {
  const box = $('#slog', root); if (!box) return;
  try {
    const list = api.stageLog ? await api.stageLog(rootId) : [];
    const when = (iso) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    box.innerHTML = list.length ? `<ol class="slog">${list.slice().reverse().map((r) => `<li class="${r.via === 'cliente' ? 'cli' : ''}">
      <b>${r.from_stage ? `${STAGE[r.from_stage] || r.from_stage} → ` : ''}${STAGE[r.to_stage] || r.to_stage}</b>
      <small>${r.via === 'cliente' ? 'Cliente' : r.user_id ? esc(firstName(person(r.user_id).name)) : 'Sistema'}${VIA[r.via] ? ' · ' + VIA[r.via] : ''} · ${when(r.created_at)}</small></li>`).join('')}</ol>`
      : '<p class="muted" style="font-size:13px;text-align:center;padding:12px">O histórico começa a ser registrado a partir desta atualização.</p>';
  } catch { box.innerHTML = '<p class="muted" style="font-size:13px">Histórico indisponível (atualize o schema.sql).</p>'; }
}

// rodadas de aprovação (pedidos de alteração e aprovações, da equipe e do cliente)
async function roundsBlock(root, rootId) {
  const box = $('#rounds', root);
  try {
    const list = (await api.comments(rootId)).filter((c) => c.kind === 'alteracao' || c.kind === 'aprovacao');
    box.innerHTML = list.length ? list.map((c, i) => `<div class="round ${c.kind}">
      <span class="rn">${i + 1}</span>
      <div><b>${c.kind === 'aprovacao' ? 'Aprovado' : 'Alteração pedida'}${c.from_client ? ' pelo cliente' : ''}</b><small>${esc(c.from_client ? (c.author_name || 'Cliente') : firstName(person(c.user_id).name))} · ${ago(c.created_at)}</small>
      ${c.kind === 'alteracao' ? `<p>${rich(c.body)}</p>` : ''}</div></div>`).join('') : '<p class="muted" style="font-size:13px;text-align:center;padding:12px">Nenhuma rodada de aprovação ainda.</p>';
  } catch { box.innerHTML = ''; }
}

// ---------------------------------------------------------------------
// Comentários da tarefa (equipe e cliente), atualizados em tempo real
// ---------------------------------------------------------------------
function commentsBlock(root, rootId) {
  const box = $('#cmts', root);
  let seen = 0, first = true;
  const draw = async () => {
    let list = [];
    try { list = await api.comments(rootId); } catch { /* */ }
    $('#cm-n', root).textContent = list.length ? String(list.length) : '';
    const tn = $('#tn-conversa', root);
    const open = !$('[data-pane="conversa"]', root)?.hidden;
    if (tn && open && first === false) root.__markRead?.();
    else if (tn && !open && first === false && list.length > seen) { tn.textContent = (+tn.textContent || 0) + (list.length - seen); tn.classList.add('unread'); }
    seen = list.length; first = false;
    box.innerHTML = list.length ? list.map((c) => {
      const mine = c.user_id && c.user_id === state.me.id;
      const p = c.user_id ? person(c.user_id) : null;
      const tag = c.kind === 'alteracao' ? '<span class="tag late">Pediu alteração</span>' : c.kind === 'aprovacao' ? `<span class="tag solid">${I.check} Aprovou</span>` : '';
      return `<div class="cmt ${mine ? 'mine' : ''} ${c.from_client ? 'client' : ''}">
        ${c.from_client ? `<span class="cmt-av">${esc((c.author_name || 'C').slice(0, 1).toUpperCase())}</span>` : mine ? '' : face(p || { name: c.author_name }, 30)}
        <div><div class="who-m"><b>${c.from_client ? esc(c.author_name || 'Cliente') + ' · cliente' : mine ? 'Você' : esc(firstName(p?.name || c.author_name))}</b><span>${ago(c.created_at)}</span>${tag}
          ${mine || isManager() ? `<button class="x" data-dc="${c.id}" aria-label="Apagar comentário">${I.x}</button>` : ''}</div>
        <div class="bubble-m">${rich(c.body)}</div></div></div>`;
    }).join('') : '<p class="muted" style="font-size:13px">Nenhum comentário ainda. Pedidos de alteração do cliente também aparecem aqui.</p>';
    box.scrollTop = box.scrollHeight;
  };
  draw();
  box.onclick = async (e) => {
    const d = e.target.closest('[data-dc]');
    if (d && confirm('Apagar este comentário?')) { await api.deleteComment(d.dataset.dc).catch((er) => toast(er.message)); draw(); }
  };
  const ta = $('#cm-t', root);
  fmtBar(ta, $('#cm-f', root));
  const send = async () => {
    const body = ta.value.trim(); if (!body) return;
    ta.value = '';
    try { await api.addComment(rootId, body, state.me.name); draw(); } catch (er) { toast(er.message); ta.value = body; }
  };
  $('#cm-f', root).onsubmit = (e) => { e.preventDefault(); send(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  return api.subscribeTasks ? api.subscribeTasks((type, rid) => { if (type === 'comments' && rid === rootId) draw(); }) : null;
}

// ---------------------------------------------------------------------
// Nova tarefa / editar
// ---------------------------------------------------------------------
export function newTaskSheet(pre = {}, onDone) {
  const done = onDone || (() => state.render());
  const editing = !!pre.id;
  const t = { title: '', description: '', priority: 'media', task_date: state.tab === 'visao' ? state.date : todayBR(), due_date: '', assigned_to: state.me.id, client_id: '', ...pre };
  if (!t.due_date) t.due_date = t.task_date;
  const ppl = isManager() || (pre.id && isReviewer()) ? state.people : [];
  const queue = { links: [], files: [] };
  const activeClients = state.clients.filter((c) => c.active || c.id === t.client_id);
  openSheet(`
    <div class="sheet-head"><h2>${editing ? 'Editar tarefa' : 'Nova tarefa'}</h2><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <form id="tf">
      <div class="field"><label for="tf-title">O que precisa ser feito?</label><input class="input" id="tf-title" name="title" required maxlength="140" value="${esc(t.title)}" placeholder="[DATA DE POSTAGEM] CARD &quot;NÚMERO DO CARD&quot; - &quot;NOME DA EMPRESA&quot; (&quot;TEMA DA ARTE&quot;)"></div>
      <div class="field"><label for="tf-client">Cliente</label>
        <select class="input" id="tf-client" name="client_id"><option value="">Sem cliente / interno</option>
          ${activeClients.map((c) => `<option value="${c.id}" ${t.client_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          <option value="__novo">+ Novo cliente…</option></select>
        <div class="hidden" id="nc" style="display:grid;grid-template-columns:1fr auto;gap:8px">
          <input class="input" id="nc-name" placeholder="Nome do novo cliente" maxlength="80">
          <button type="button" class="btn btn-red" id="nc-ok" style="width:auto">Criar</button>
        </div></div>
      <div class="field"><label for="tf-desc">Detalhes (opcional)</label><textarea class="input" id="tf-desc" name="description" maxlength="2000">${esc(t.description)}</textarea></div>
      <fieldset class="pub-form">
        <legend>${I.insta} Publicação <small>(opcional)</small></legend>
        <div class="field"><label>Formato</label>
          <div class="seg" id="tf-fmt"><button type="button" data-v="" class="${t.post_format ? '' : 'on'}">—</button>${Object.entries(FORMATS).map(([k, v]) => `<button type="button" data-v="${k}" class="${t.post_format === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
        <div class="field"><label for="tf-at">Data e hora da postagem</label><input class="input" type="datetime-local" id="tf-at" name="post_at" value="${toLocalInput(t.post_at)}"></div>
        <div class="field" style="margin-bottom:0"><label for="tf-cap">Legenda</label><textarea class="input" id="tf-cap" name="caption" rows="4" maxlength="2200" placeholder="Texto que vai no post, com hashtags">${esc(t.caption || '')}</textarea></div>
        ${isReviewer() ? '<div id="tf-qa" style="margin-top:12px"></div>' : ''}
      </fieldset>
      <div class="field"><label>Prioridade</label>
        <div class="seg" id="prio">${Object.entries(PRIOS).map(([k, v]) => `<button type="button" data-v="${k}" class="${t.priority === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="row2">
        <div class="field"><label for="tf-d">Data da demanda</label><input class="input" id="tf-d" type="date" name="task_date" required value="${t.task_date}"></div>
        <div class="field"><label for="tf-p">Prazo de entrega</label><input class="input" id="tf-p" type="date" name="due_date" required value="${t.due_date}"></div>
      </div>
      ${ppl.length ? `<div class="field"><label>Responsável</label>
        <div class="people" id="who">${ppl.map((x) => `<button type="button" data-p="${x.id}" class="${t.assigned_to === x.id ? 'on' : ''}">${face(x, 40)}${esc(firstName(x.name))}${x.id === state.me.id ? ' (eu)' : ''}</button>`).join('')}</div></div>`
      : '<p class="muted" style="font-size:13px;margin-bottom:14px">Esta tarefa será adicionada à sua lista.</p>'}
      ${editing ? '' : `<div class="field"><label>Anexos</label>
        <div class="att" id="q-list"></div>
        <div class="att-add">
          <button type="button" class="btn btn-ghost btn-sm" id="q-link" style="width:100%">${I.link} Link</button>
          <label class="btn btn-ghost btn-sm" style="width:100%;cursor:pointer">${I.clip} Imagem ou arquivo
            <input type="file" id="q-file" class="sr" multiple accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.txt"></label>
        </div></div>`}
      <div class="err" id="tf-err"></div>
      <div class="actions"><button class="btn btn-red" type="submit">${editing ? 'Salvar alterações' : 'Criar tarefa'} ${I.arrow}</button></div>
    </form>`,
  (root, close) => {
    const tfFmt = $('#tf-fmt', root);
    tfFmt.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; t.post_format = b.dataset.v || null; tfFmt.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    const seg = $('#prio', root);
    seg.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; t.priority = b.dataset.v; seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    const who = $('#who', root);
    if (who) who.onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; t.assigned_to = b.dataset.p; who.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    const sel = $('#tf-client', root), nc = $('#nc', root);
    let lastClient = sel.value;
    sel.onchange = () => {
      if (sel.value === '__novo') { nc.classList.remove('hidden'); $('#nc-name', root).focus(); sel.value = lastClient; }
      else { lastClient = sel.value; nc.classList.add('hidden'); }
    };
    const createClient = (e) => {
      const name = $('#nc-name', root).value.trim();
      if (!name) return $('#nc-name', root).focus();
      busy($('#nc-ok', root), async () => {
        try {
          const c = await api.createClient(name);
          state.clients.push(c); state.clients.sort((a, b) => a.name.localeCompare(b.name));
          const o = new Option(c.name, c.id, true, true);
          sel.insertBefore(o, sel.querySelector('[value="__novo"]'));
          lastClient = c.id; nc.classList.add('hidden'); $('#nc-name', root).value = '';
          toast(`${c.name} adicionado aos clientes.`);
        } catch (er) { toast(er.message); }
      });
    };
    $('#nc-ok', root).onclick = createClient;
    $('#nc-name', root).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); createClient(); } };
    const td = root.querySelector('[name=task_date]'), dd = root.querySelector('[name=due_date]');
    td.onchange = () => { if (dd.value < td.value) dd.value = td.value; };
    const drawQ = () => {
      const ql = $('#q-list', root); if (!ql) return;
      ql.innerHTML = [...queue.links.map((u, k) => `<div class="att-row">${I.link}<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u)}</span><button type="button" class="x" data-ql="${k}">${I.x}</button></div>`),
        ...queue.files.map((f, k) => `<div class="att-row">${I.file}<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><button type="button" class="x" data-qf="${k}">${I.x}</button></div>`)].join('');
    };
    if (!editing) {
      $('#q-link', root).onclick = () => { const u = prompt('Cole o link (Drive, Figma, Canva…):'); if (u) { queue.links.push(/^https?:\/\//i.test(u) ? u.trim() : `https://${u.trim()}`); drawQ(); } };
      $('#q-file', root).onchange = (e) => { const all = [...e.target.files]; if (all.some((f) => f.size > 150 * 1024 * 1024)) toast('Arquivos acima de 150 MB foram ignorados.'); queue.files.push(...all.filter((f) => f.size <= 150 * 1024 * 1024)); e.target.value = ''; drawQ(); };
      $('#q-list', root).onclick = (e) => {
        const l = e.target.closest('[data-ql]'); if (l) { queue.links.splice(+l.dataset.ql, 1); drawQ(); }
        const f = e.target.closest('[data-qf]'); if (f) { queue.files.splice(+f.dataset.qf, 1); drawQ(); }
      };
    }
    const qaBox = $('#tf-qa', root);
    if (qaBox) postAutomation(editing ? (t.root_id || t.id) : null).then((ex) => { qaBox.innerHTML = quickAutoHtml('tfa', ex); bindQuickAuto(root, 'tfa'); });
    fmtBar($('#tf-desc', root));
    $('#tf', root).onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const qa = qaBox ? readQuickAuto(root, 'tfa') : null;
      if (qa?.error) return ($('#tf-err', root).textContent = qa.error);
      if (qa && !(f.client_id && f.client_id !== '__novo')) return ($('#tf-err', root).textContent = 'Para criar a automação, escolha o cliente do post.');
      if (f.due_date < f.task_date) return ($('#tf-err', root).textContent = 'O prazo não pode ser antes da data da demanda.');
      const payload = {
        title: f.title.trim(), description: f.description.trim(), priority: t.priority, task_date: f.task_date, due_date: f.due_date,
        assigned_to: isManager() ? t.assigned_to : state.me.id, client_id: f.client_id && f.client_id !== '__novo' ? f.client_id : null,
        post_format: t.post_format || null, post_at: fromLocalInput(f.post_at), caption: (f.caption || '').trim()
      };
      busy(e.submitter || e.target.querySelector('[type=submit]'), async () => {
        try {
          let rootId = t.root_id || t.id;
          let saved = null;
          if (editing) saved = await api.updateTask(t.id, payload);
          else {
            const created = await api.createTask({ ...payload, created_by: state.me.id });
            rootId = created.root_id || created.id;
            for (const u of queue.links) await api.addLink(rootId, u, '').catch(() => {});
            for (const file of queue.files) await api.addFile(rootId, file).catch((er) => toast(er.message));
          }
          if (qa) await createQuickAuto(qa, { rootId, clientId: payload.client_id, title: payload.title }).catch((er) => toast(`A tarefa foi salva, mas a automação não: ${er.message}`));
          close();
          const who2 = person(payload.assigned_to);
          toast(editing ? 'Tarefa atualizada.' : payload.assigned_to === state.me.id ? 'Tarefa criada.' : `Tarefa enviada para ${firstName(who2.name)}.`);
          done(editing ? { ...payload, ...(saved || {}) } : undefined);
        } catch (er) { $('#tf-err', root).textContent = er.message; }
      });
    };
  });
}

// Onboarding: modelos de formulário (etapas com perguntas), links temporários para o cliente,
// respostas guardadas no CRM e checklists de entrada de clientes e de funcionários
import { api } from './api.js';
import { I, state, $, esc, toast, face, firstName, person, clientName, clientColor, isManager, isReviewer, openSheet, busy, emptyBox, ago, ROLES } from './ui.js';

const view = () => document.getElementById('view');
const uidq = () => Math.random().toString(36).slice(2, 9);
import { DEFAULT_TEMPLATE, SURVEY_TEMPLATE, q } from './onb-modelo.js';
export { DEFAULT_TEMPLATE, SURVEY_TEMPLATE };
export const Q_TYPES = { estrelas: 'Estrelas (1 a 5)', nota: 'Nota de 0 a 10', texto: 'Resposta curta', longo: 'Parágrafo', escolha: 'Uma opção', multipla: 'Várias opções', email: 'E-mail', telefone: 'Telefone', data: 'Data', arquivo: 'Arquivo / imagem' };

export const CHECK_DEFAULTS = {
  cliente: ['Contrato assinado', 'Primeiro pagamento confirmado', 'Grupo de WhatsApp criado', 'Formulário de onboarding respondido', 'Instagram e página do Facebook compartilhados com a Elevate', 'Conta de anúncios compartilhada', 'Pasta do cliente criada no Drive', 'Logo e identidade visual recebidos', 'Reunião de kickoff realizada', 'Planejamento do primeiro mês aprovado'],
  funcionario: ['Integração ao time', 'Apresentação ao time', 'Leitura do manual da marca Elevate', 'Treinamento no CRM (Kanban, status do dia, aprovação)', 'Conta no CRM criada e função definida', 'E-mail, Drive e Meta Business liberados', 'Acompanhar uma entrega com a gestora', 'Primeira tarefa entregue']
};
const isPesq = (x) => (x?.kind || 'onboarding') === 'pesquisa';
const kindOf = (x) => x?.kind || 'onboarding';
// etapas padrão: as que o admin salvou nas Configurações, ou as da Elevate
const checkDefaults = (kind) => (Array.isArray(state.settings?.onb_checklist?.[kind]) && state.settings.onb_checklist[kind].length ? state.settings.onb_checklist[kind] : CHECK_DEFAULTS[kind]);

// arrastar e soltar para reordenar (mouse e toque) pela alça ⋮⋮
export function sortable(list, itemSel, onMove) {
  let drag = null;
  list.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.drag-h'); if (!h) return;
    const it = h.closest(itemSel); if (!it) return;
    e.preventDefault();
    const items = [...list.querySelectorAll(itemSel)];
    drag = { it, from: items.indexOf(it), y0: e.clientY };
    it.classList.add('dragging'); h.setPointerCapture(e.pointerId);
  });
  list.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.it.style.transform = `translateY(${e.clientY - drag.y0}px)`;
    const others = [...list.querySelectorAll(itemSel)].filter((x) => x !== drag.it);
    others.forEach((o) => o.classList.remove('drop-before', 'drop-after'));
    const tgt = others.find((o) => { const r = o.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom; });
    if (tgt) { const r = tgt.getBoundingClientRect(); tgt.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after'); }
  });
  const end = (e) => {
    if (!drag) return;
    const all = [...list.querySelectorAll(itemSel)];
    const others = all.filter((x) => x !== drag.it);
    let to = drag.from;
    const tgt = others.find((o) => o.classList.contains('drop-before') || o.classList.contains('drop-after'));
    if (tgt) { to = others.indexOf(tgt) + (tgt.classList.contains('drop-after') ? 1 : 0); }
    others.forEach((o) => o.classList.remove('drop-before', 'drop-after'));
    drag.it.classList.remove('dragging'); drag.it.style.transform = '';
    const from = drag.from; drag = null;
    if (to !== from) onMove(from, to);
  };
  list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
}
const moveItem = (arr, from, to) => { const [x] = arr.splice(from, 1); arr.splice(to, 0, x); };
const DRAG = '<span class="drag-h" title="Arraste para reordenar" aria-label="Arraste para reordenar">⋮⋮</span>';

export const onbUrl = (token) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}onboarding.html?t=${token}${api.demo ? '&demo' : ''}`;

let tab = 'forms';
export async function viewOnboarding(t) {
  if (t) tab = t;
  const rev = isReviewer(), mgr = isManager();
  const TABS = [rev && ['forms', 'Formulários enviados'], rev && ['modelos', 'Modelos'], rev && ['clientes', 'Entrada de clientes'], ['equipe', mgr ? 'Entrada de funcionários' : 'Minha entrada']].filter(Boolean);
  if (!TABS.some(([k]) => k === tab)) tab = TABS[0][0];
  view().innerHTML = `
    <header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
      <div class="hello"><small>Boas-vindas de clientes e da equipe</small><h1>Onboarding</h1></div>
      ${rev ? `<button class="icon-btn" id="ob-send" aria-label="Enviar onboarding" title="Enviar onboarding para um cliente">${I.send}</button>` : ''}</header>
    <div class="page">
      <nav class="tabs rise" id="ob-tabs">${TABS.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</nav>
      <div id="ob-body" style="margin-top:16px"></div>
    </div>`;
  $('#ob-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) viewOnboarding(b.dataset.t); };
  const sendBtn = $('#ob-send'); if (sendBtn) sendBtn.onclick = () => sendSheet();
  await ({ forms: tabForms, modelos: tabModelos, clientes: () => tabChecklists('cliente'), equipe: () => tabChecklists('funcionario') })[tab]();
}

// ---------- Formulários enviados ----------
async function tabForms() {
  const forms = (await api.onbForms().catch((e) => { toast(e.message); return []; })).filter((f) => !isPesq(f));
  const stateOf = (f) => (f.status === 'concluido' ? ['ok', 'Concluído'] : new Date(f.expires_at) < new Date() ? ['exp', 'Link expirado'] : f.current_step ? ['and', `Respondendo · etapa ${f.current_step + 1} de ${f.steps.length}`] : ['env', 'Enviado']);
  $('#ob-body').innerHTML = `
    <div class="section-title"><h2>Formulários</h2><button class="btn btn-red btn-sm" id="ob-send2" style="width:auto">${I.send} Enviar para um cliente</button></div>
    ${forms.length ? `<div class="list">${forms.map((f, i) => { const [k, l] = stateOf(f); const n = Object.keys(f.answers || {}).length; const tot = f.steps.reduce((a, s) => a + s.questions.length, 0); return `
      <button class="cl-task card rise ob-row" style="--i:${i}" data-f="${f.id}">
        <span class="client-logo cl-logo" style="width:40px;height:40px;--cc:${clientColor(state.clients.find((c) => c.id === f.client_id)) || 'var(--line-hi)'}"><b style="font-size:12px">${esc((clientName(f.client_id) || '?').slice(0, 2).toUpperCase())}</b></span>
        <span class="info"><b>${esc(clientName(f.client_id) || 'Cliente removido')}</b><small>${esc(f.name)} · ${n}/${tot} respostas · enviado ${ago(f.created_at)}</small>
          <span class="ob-prog"><i style="width:${tot ? Math.round((n / tot) * 100) : 0}%"></i></span></span>
        <span class="ob-st s-${k}">${l}</span></button>`; }).join('')}</div>` : emptyBox('Nenhum onboarding enviado ainda.<br>Escolha um modelo e envie o link para o cliente.')}`;
  $('#ob-send2').onclick = () => sendSheet();
  $('#ob-body').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) answersSheet(forms.find((f) => f.id === b.dataset.f)); };
}

async function sendSheet(preClient = '', kind = 'onboarding', after = null) {
  const pesq = kind === 'pesquisa';
  let tpls = (await api.onbTemplates().catch(() => [])).filter((t) => kindOf(t) === kind);
  if (!tpls.length) { tpls = [await api.saveOnbTemplate(pesq ? SURVEY_TEMPLATE() : DEFAULT_TEMPLATE())]; }
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${pesq ? 'Pesquisa de satisfação' : 'Onboarding'}</small><h2>Enviar para um cliente</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <form id="sf">
      <div class="field"><label>Para quem?</label>
        <div class="seg" id="sf-mode"><button type="button" data-v="novo" class="${preClient || pesq ? '' : 'on'}">${I.plus} Cliente novo</button><button type="button" data-v="existente" class="${preClient || pesq ? 'on' : ''}">Cliente já cadastrado</button></div></div>
      <div class="field" id="sf-new" ${preClient || pesq ? 'hidden' : ''}><label for="sf-n">Nome do cliente novo</label><input class="input" id="sf-n" maxlength="80" placeholder="Ex.: Clínica Vitta"><small class="muted">O cliente é criado no CRM (Clientes, Kanban, Agenda, Relatórios…) ao gerar o link.</small></div>
      <div class="field" id="sf-old" ${preClient || pesq ? '' : 'hidden'}><label for="sf-c">Cliente</label><select class="input" id="sf-c"><option value="">Escolha…</option>${state.clients.map((c) => `<option value="${c.id}" ${preClient === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="sf-t">Modelo</label><select class="input" id="sf-t" required>${tpls.map((t) => `<option value="${t.id}">${esc(t.name)} · ${t.steps.length} etapas</option>`).join('')}</select></div>
      <div class="field"><label for="sf-d">O link vale por</label><select class="input" id="sf-d">${[[3, '3 dias'], [7, '7 dias'], [15, '15 dias'], [30, '30 dias']].map(([v, l]) => `<option value="${v}" ${v === 7 ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="err" id="sf-err"></div>
      <div class="actions"><button class="btn btn-red" type="submit">Gerar link ${I.arrow}</button></div>
    </form>
    <div id="sf-out"></div>`,
  (root) => {
    let mode = preClient || pesq ? 'existente' : 'novo';
    $('#sf-mode', root).onclick = (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return; mode = b.dataset.v;
      root.querySelectorAll('#sf-mode button').forEach((x) => x.classList.toggle('on', x === b));
      $('#sf-new', root).hidden = mode !== 'novo'; $('#sf-old', root).hidden = mode === 'novo';
      (mode === 'novo' ? $('#sf-n', root) : $('#sf-c', root)).focus();
    };
    $('#sf', root).onsubmit = (e) => {
      e.preventDefault();
      const newName = $('#sf-n', root).value.trim();
      let c = $('#sf-c', root).value;
      if (mode === 'novo' && !newName) return ($('#sf-err', root).textContent = 'Escreva o nome do cliente novo.');
      if (mode === 'novo' && state.clients.some((x) => x.name.toLowerCase() === newName.toLowerCase()) && !confirm(`Já existe um cliente chamado "${newName}". Criar outro com o mesmo nome?`)) return;
      if (mode === 'existente' && !c) return ($('#sf-err', root).textContent = 'Escolha o cliente.');
      busy(e.submitter, async () => {
        try {
          if (mode === 'novo') { const nc = await api.createClient(newName); c = nc.id; state.clients = await api.clients(); }
          const r = await api.newOnbForm($('#sf-t', root).value, c, Number($('#sf-d', root).value));
          const url = onbUrl(r.token);
          const msg = pesq ? `Olá! Queremos saber como está o nosso trabalho. Leva 1 minuto: ${url}` : `Olá! Seja bem-vindo(a) à Elevate. Para começarmos, responda o nosso onboarding: ${url}`;
          $('#sf', root).hidden = true;
          $('#sf-out', root).innerHTML = `<div class="ap-box info"><b>${I.check} Link criado</b><p>Envie para ${esc(clientName(c))}. As respostas ficam salvas aqui no CRM, etapa por etapa.</p></div>
            <input class="input" readonly value="${esc(url)}" id="sf-url" style="font-size:13px">
            <div class="att-add" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px">
              <button class="btn btn-white btn-sm" id="sf-copy" style="width:100%">Copiar</button>
              <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">WhatsApp</a>
              <a class="btn btn-ghost btn-sm" style="width:100%;text-decoration:none" target="_blank" rel="noopener" href="${esc(url)}">Abrir</a></div>`;
          $('#sf-copy', root).onclick = async () => { try { await navigator.clipboard.writeText(url); } catch { $('#sf-url', root).select(); document.execCommand('copy'); } toast('Link copiado!'); };
          if (after) after(); else if (state.tab === 'onboarding' && tab === 'forms') tabForms();
        } catch (er) { $('#sf-err', root).textContent = er.message; }
      });
    };
  });
}

function fmtAnswer(qq, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">Sem resposta</span>';
  if (qq.type === 'estrelas') return `<span class="stars-mini">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= Number(v) ? 'on' : ''}">★</i>`).join('')}</span> ${Number(v)}/5`;
  if (qq.type === 'nota') return `<b>${Number(v)}</b>/10`;
  if (qq.type === 'arquivo') return (Array.isArray(v) ? v : [v]).map((f) => `<a href="${esc(f.url || f)}" target="_blank" rel="noopener">${I.file} ${esc(f.name || 'arquivo')}</a>`).join('<br>');
  if (Array.isArray(v)) return v.map((x) => `<span class="tag">${esc(x)}</span>`).join(' ');
  return esc(String(v)).replace(/\n/g, '<br>');
}
function exportHtml(f) {
  const rows = f.steps.map((st, i) => `<h2>${i + 1}. ${esc(st.title)}</h2>${st.questions.map((qq) => `<div class="q"><b>${esc(qq.label)}</b><p>${fmtAnswer(qq, f.answers?.[qq.id]).replace(/<svg[\s\S]*?<\/svg>/g, '')}</p></div>`).join('')}`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${isPesq(f) ? 'Pesquisa' : 'Onboarding'} · ${esc(clientName(f.client_id))}</title>
  <style>body{font-family:Arial,Helvetica,sans-serif;color:#181818;max-width:760px;margin:32px auto;padding:0 20px;line-height:1.5}
  header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #cc0000;padding-bottom:12px;margin-bottom:18px}
  h1{font-size:24px;margin:0}h2{font-size:17px;color:#cc0000;margin:24px 0 8px}.q{border-bottom:1px solid #ddd;padding:8px 0}.q b{display:block;font-size:13px;color:#555}.q p{margin:4px 0 0;font-size:14px}
  .tag{display:inline-block;border:1px solid #ccc;padding:1px 6px;margin:2px;font-size:12px}.muted{color:#999}.foot{margin-top:24px;font-size:12px;color:#555}a{color:#cc0000}</style></head>
  <body><header><div><small>${esc(f.name)}</small><h1>${esc(clientName(f.client_id) || 'Cliente')}</h1></div><img src="${location.origin}${location.pathname.replace(/[^/]*$/, '')}assets/img/logo-181818.svg" width="110" alt="Elevate"></header>
  ${rows}
  <p class="foot">${f.status === 'concluido' ? `Finalizado em ${new Date(f.submitted_at || f.updated_at).toLocaleString('pt-BR')}${f.consent_name ? ` · aceite de uso das informações por ${esc(f.consent_name)}${f.consent_at ? ' em ' + new Date(f.consent_at).toLocaleString('pt-BR') : ''}` : ''}.` : 'Ainda não finalizado pelo cliente.'}</p></body></html>`;
}
function exportOnb(f, kind) {
  const html = exportHtml(f);
  const name = `${isPesq(f) ? 'Pesquisa' : 'Onboarding'} - ${clientName(f.client_id) || 'cliente'}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]+/g, '');
  if (kind === 'doc') {
    const blob = new Blob(['﻿', html], { type: 'application/msword' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.doc`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return;
  }
  const w = window.open('', '_blank');
  if (!w) return toast('Libere as janelas pop-up para exportar o PDF.');
  w.document.write(html.replace('</body>', '<script>window.onload=()=>setTimeout(()=>print(),300)<\/script></body>'));
  w.document.close();
}
function answersSheet(f, after = null) {
  const refresh = () => (after ? after() : state.tab === 'onboarding' ? tabForms() : null);
  const url = onbUrl(f.token);
  const expired = new Date(f.expires_at) < new Date();
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${esc(f.name)}</small><h2>${esc(clientName(f.client_id) || 'Cliente')}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="ob-exp"><button class="btn btn-white btn-sm" id="an-pdf">${I.file} Exportar PDF</button><button class="btn btn-ghost btn-sm" id="an-doc">${I.file} Baixar Word (.doc)</button></div>
    ${f.status === 'concluido' ? `<div class="ap-box info"><b>${I.check} Finalizado ${f.submitted_at ? ago(f.submitted_at) : ''}</b><p>${f.consent_name ? `Aceite de uso das informações por <b>${esc(f.consent_name)}</b>${f.consent_at ? ` em ${new Date(f.consent_at).toLocaleString('pt-BR')}` : ''}. ` : ''}As respostas ficam salvas no CRM.</p></div>`
      : `<div class="ap-box warn"><b>${I.clock} ${expired ? 'O link expirou' : 'Aguardando o cliente'}</b><p>${expired ? 'Só o link expirou: as respostas já dadas continuam salvas aqui. Gere um novo link para o cliente terminar.' : `Link válido até ${new Date(f.expires_at).toLocaleDateString('pt-BR')}.`}</p>
        <div class="ob-exp" style="margin-top:10px">${expired ? '' : '<button class="btn btn-ghost btn-sm" id="an-copy">Copiar link</button>'}<button class="btn btn-ghost btn-sm" id="an-renew">Gerar novo link (7 dias)</button></div></div>`}
    ${f.steps.map((s, i) => `<section class="ob-ans"><h3><span>${i + 1}</span>${esc(s.title)}</h3>
      ${s.questions.map((qq) => `<div class="ob-a"><small>${esc(qq.label)}</small><div>${fmtAnswer(qq, f.answers?.[qq.id])}</div></div>`).join('')}</section>`).join('')}
    <div class="actions">${isManager() ? '<button class="btn btn-ghost" id="an-del" style="color:var(--red-hi)">Excluir formulário</button>' : ''}</div>`,
  (root, close) => {
    $('#an-pdf', root).onclick = () => exportOnb(f, 'pdf');
    $('#an-doc', root).onclick = () => exportOnb(f, 'doc');
    const cp = $('#an-copy', root); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copiado!'); } catch { toast(url); } };
    const rn = $('#an-renew', root);
    if (rn) rn.onclick = () => {
      if (!confirm('Gerar um novo link? O link anterior deixa de funcionar; as respostas já dadas continuam salvas.')) return;
      busy(rn, async () => {
        try {
          const r = await api.renewOnbForm(f.id, 7);
          const nu = onbUrl(r.token);
          try { await navigator.clipboard.writeText(nu); toast('Novo link criado e copiado!'); } catch { toast('Novo link criado.'); }
          close(); refresh();
        } catch (er) { toast(er.message); }
      });
    };
    const d = $('#an-del', root); if (d) d.onclick = async () => { if (!confirm('Excluir este formulário e todas as respostas? Isso não pode ser desfeito.')) return; try { await api.deleteOnbForm(f.id); close(); toast('Formulário excluído.'); refresh(); } catch (er) { toast(er.message); } };
  });
}

// ---------- Modelos ----------
async function tabModelos() {
  const tpls = (await api.onbTemplates().catch((e) => { toast(e.message); return []; })).filter((t) => !isPesq(t));
  $('#ob-body').innerHTML = `
    <div class="section-title"><h2>Modelos de onboarding</h2><span class="ob-acts"><button class="btn btn-ghost btn-sm" id="tp-base" style="width:auto">${I.spark} Usar o modelo Elevate</button><button class="btn btn-red btn-sm" id="tp-new" style="width:auto">${I.plus} Criar do zero</button></span></div>
    ${tpls.length ? `<div class="cl-grid">${tpls.map((t) => `<div class="card ob-tpl rise">
      <b>${esc(t.name)}</b><small>${t.steps.length} etapas · ${t.steps.reduce((a, s) => a + s.questions.length, 0)} perguntas</small>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}
      <div class="ob-tpl-a"><button class="btn btn-white btn-sm" data-ed="${t.id}">${I.pencil} Editar</button><button class="btn btn-ghost btn-sm" data-dup="${t.id}">Duplicar</button><button class="icon-btn" data-del="${t.id}" aria-label="Excluir modelo">${I.trash}</button></div></div>`).join('')}</div>`
      : emptyBox('Nenhum modelo ainda.<br>Comece pelo modelo Elevate e personalize, ou crie do zero.')}`;
  $('#tp-base').onclick = () => builder(DEFAULT_TEMPLATE());
  $('#tp-new').onclick = () => builder({ name: 'Novo onboarding', description: '', consent_text: DEFAULT_TEMPLATE().consent_text, steps: [{ title: 'Etapa 1', questions: [q('Pergunta 1'), q('Pergunta 2'), q('Pergunta 3')] }] });
  $('#ob-body').onclick = async (e) => {
    const ed = e.target.closest('[data-ed]'); if (ed) return builder(structuredClone(tpls.find((t) => t.id === ed.dataset.ed)));
    const du = e.target.closest('[data-dup]'); if (du) { const t = structuredClone(tpls.find((x) => x.id === du.dataset.dup)); delete t.id; t.name += ' (cópia)'; return builder(t); }
    const de = e.target.closest('[data-del]');
    if (de && confirm('Excluir este modelo? Os formulários já enviados continuam salvos.')) { try { await api.deleteOnbTemplate(de.dataset.del); tabModelos(); } catch (er) { toast(er.message); } }
  };
}

function builder(t, after = null) {
  const pesq = isPesq(t);
  t.steps.forEach((s) => s.questions.forEach((qq) => { qq.id = qq.id || uidq(); qq.options = qq.options || []; }));
  const draw = (root) => {
    $('#bd-steps', root).innerHTML = t.steps.map((s, si) => `
      <section class="bd-step card">
        <div class="bd-step-h"><span class="bd-n">${si + 1}</span><input class="input" data-st="${si}" value="${esc(s.title)}" placeholder="Título da etapa" aria-label="Título da etapa ${si + 1}">
          <button type="button" class="icon-btn" data-mvs="${si}:-1" aria-label="Subir etapa" ${si ? '' : 'disabled'}>${I.back}</button>
          <button type="button" class="icon-btn" data-rms="${si}" aria-label="Remover etapa">${I.trash}</button></div>
        ${s.questions.length > 3 ? '<p class="muted bd-tip">Dica: até 3 perguntas por tela deixa o formulário mais leve.</p>' : ''}
        ${s.questions.map((qq, qi) => `<div class="bd-q">
          <input class="input" data-ql="${si}:${qi}" value="${esc(qq.label)}" placeholder="Pergunta" aria-label="Pergunta">
          <div class="bd-q-row">
            <select class="input" data-qt="${si}:${qi}" aria-label="Tipo de resposta">${Object.entries(Q_TYPES).map(([k, v]) => `<option value="${k}" ${qq.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <label class="ag-ck"><input type="checkbox" data-qr="${si}:${qi}" ${qq.required ? 'checked' : ''}> Obrigatória</label>
            <button type="button" class="icon-btn" data-rmq="${si}:${qi}" aria-label="Remover pergunta">${I.x}</button>
          </div>
          ${['escolha', 'multipla'].includes(qq.type) ? `<textarea class="input bd-opts" data-qo="${si}:${qi}" rows="2" placeholder="Uma opção por linha">${esc(qq.options.join('\n'))}</textarea>` : ''}
        </div>`).join('')}
        <button type="button" class="btn btn-ghost btn-sm" data-addq="${si}" style="width:auto">${I.plus} Pergunta</button>
      </section>`).join('');
  };
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${pesq ? 'Modelo de pesquisa de satisfação' : 'Modelo de onboarding'}</small><h2>${t.id ? 'Editar modelo' : 'Novo modelo'}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="field"><label for="bd-n">Nome do modelo</label><input class="input" id="bd-n" value="${esc(t.name)}" maxlength="120"></div>
    <div class="field"><label for="bd-d">Descrição (só a equipe vê)</label><input class="input" id="bd-d" value="${esc(t.description || '')}" maxlength="300"></div>
    <div class="section-title"><h2>Etapas</h2><span>cada etapa é uma tela para o cliente</span></div>
    <div id="bd-steps" class="bd-steps"></div>
    <button type="button" class="btn btn-white" id="bd-adds">${I.plus} Adicionar etapa</button>
    <div class="field" style="margin-top:18px"><label for="bd-c">${pesq ? 'Texto de aceite (opcional: deixe vazio para não pedir)' : 'Texto de aceite (última tela)'}</label><textarea class="input" id="bd-c" rows="4" maxlength="2000">${esc(t.consent_text || '')}</textarea></div>
    <div class="err" id="bd-err"></div>
    <div class="actions"><button class="btn btn-red" id="bd-save">Salvar modelo ${I.arrow}</button></div>`,
  (root, close) => {
    draw(root);
    const at = (v) => v.split(':').map(Number);
    const box = $('#bd-steps', root);
    box.oninput = (e) => {
      const el = e.target;
      if (el.dataset.st !== undefined) t.steps[Number(el.dataset.st)].title = el.value;
      if (el.dataset.ql) { const [a, b] = at(el.dataset.ql); t.steps[a].questions[b].label = el.value; }
      if (el.dataset.qo) { const [a, b] = at(el.dataset.qo); t.steps[a].questions[b].options = el.value.split('\n').map((x) => x.trim()).filter(Boolean); }
    };
    box.onchange = (e) => {
      const el = e.target;
      if (el.dataset.qt) { const [a, b] = at(el.dataset.qt); t.steps[a].questions[b].type = el.value; draw(root); }
      if (el.dataset.qr) { const [a, b] = at(el.dataset.qr); t.steps[a].questions[b].required = el.checked; }
    };
    box.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.addq) { t.steps[Number(b.dataset.addq)].questions.push(q('')); draw(root); }
      if (b.dataset.rmq && confirm('Remover esta pergunta?')) { const [a, c] = at(b.dataset.rmq); t.steps[a].questions.splice(c, 1); draw(root); }
      if (b.dataset.rms && confirm('Remover esta etapa?')) { t.steps.splice(Number(b.dataset.rms), 1); draw(root); }
      if (b.dataset.mvs) { const [a] = at(b.dataset.mvs); [t.steps[a - 1], t.steps[a]] = [t.steps[a], t.steps[a - 1]]; draw(root); }
    };
    $('#bd-adds', root).onclick = () => { t.steps.push({ title: `Etapa ${t.steps.length + 1}`, questions: [q(''), q(''), q('')] }); draw(root); };
    $('#bd-save', root).onclick = (e) => {
      t.name = $('#bd-n', root).value.trim(); t.description = $('#bd-d', root).value.trim(); t.consent_text = $('#bd-c', root).value.trim();
      t.steps.forEach((s) => { s.questions = s.questions.filter((x) => x.label.trim()); });
      t.steps = t.steps.filter((s) => s.questions.length);
      if (!t.name) return ($('#bd-err', root).textContent = 'Dê um nome ao modelo.');
      if (!t.steps.length) return ($('#bd-err', root).textContent = 'Adicione pelo menos uma etapa com perguntas.');
      if (!pesq && !t.consent_text) return ($('#bd-err', root).textContent = 'Escreva o texto de aceite.');
      busy(e.currentTarget, async () => {
        try { await api.saveOnbTemplate(t); close(); toast('Modelo salvo.'); if (after) after(); else viewOnboarding('modelos'); } catch (er) { $('#bd-err', root).textContent = er.message; }
      });
    };
  });
}

// ---------- Checklists de entrada ----------
async function tabChecklists(kind) {
  const mgr = isManager();
  const rows = await api.onbChecklists(kind).catch((e) => { toast(e.message); return []; });
  const subjects = kind === 'cliente' ? state.clients.map((c) => ({ id: c.id, name: c.name, sub: c.ig_username ? '@' + c.ig_username : '', c }))
    : (mgr ? state.people : [state.me]).map((p) => ({ id: p.id, name: p.name, sub: ROLES[p.role], p }));
  const key = kind === 'cliente' ? 'client_id' : 'profile_id';
  const rowOf = (id) => rows.find((r) => r[key] === id);
  const pct = (r) => { const it = r?.items || []; return it.length ? Math.round((it.filter((x) => x.done).length / it.length) * 100) : 0; };
  $('#ob-body').innerHTML = `
    <div class="section-title"><h2>${kind === 'cliente' ? 'Entrada de clientes' : mgr ? 'Entrada de funcionários' : 'Minha entrada na Elevate'}</h2>${state.me.role === 'admin' ? `<button class="btn btn-ghost btn-sm" id="oc-std" style="width:auto">${I.pencil} Etapas padrão</button>` : '<span>checklist com progresso</span>'}</div>
    <div class="list">${subjects.map((s, i) => { const r = rowOf(s.id); const p = pct(r); return `
      <button class="cl-task card rise ob-row" style="--i:${i}" data-s="${s.id}">
        ${s.p ? face(s.p, 40) : `<span class="client-logo cl-logo" style="width:40px;height:40px;--cc:${clientColor(s.c) || 'var(--line-hi)'}"><b style="font-size:12px">${esc(s.name.slice(0, 2).toUpperCase())}</b></span>`}
        <span class="info"><b>${esc(s.name)}</b><small>${r ? `${r.items.filter((x) => x.done).length}/${r.items.length} itens` : 'Checklist não iniciado'}${s.sub ? ' · ' + esc(s.sub) : ''}</small><span class="ob-prog"><i style="width:${p}%"></i></span></span>
        <span class="ob-pct ${p === 100 ? 'ok' : ''}">${r ? p + '%' : '—'}</span></button>`; }).join('') || emptyBox('Ninguém por aqui ainda.')}</div>`;
  const std = $('#oc-std'); if (std) std.onclick = () => stdSheet(kind, () => tabChecklists(kind));
  $('#ob-body').onclick = (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const s = subjects.find((x) => x.id === b.dataset.s);
    checklistSheet(kind, s, rowOf(s.id) || { kind, [key]: s.id, items: checkDefaults(kind).map((text) => ({ text, done: false })) }, () => tabChecklists(kind));
  };
}

// admin: ordem e itens padrão para os próximos checklists (arraste para reordenar)
function stdSheet(kind, after) {
  const items = [...checkDefaults(kind)];
  const draw = (root) => {
    $('#sd-l', root).innerHTML = items.map((t, i) => `<div class="ck-item sd-item">${DRAG}<span class="sd-n">${i + 1}</span><input class="input" data-i="${i}" value="${esc(t)}" maxlength="200" aria-label="Etapa ${i + 1}"><button type="button" class="x" data-rm="${i}" aria-label="Remover etapa">${I.x}</button></div>`).join('');
  };
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${kind === 'cliente' ? 'Entrada de clientes' : 'Entrada de funcionários'}</small><h2>Etapas padrão</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <p class="muted" style="font-size:13px;margin-bottom:12px">Arraste pela alça ⋮⋮ para mudar a ordem. Vale para os próximos checklists; os que já começaram continuam como estão (dá para reordenar cada um também).</p>
    <div class="ck-list" id="sd-l"></div>
    <form class="ck-add" id="sd-f"><label class="sr" for="sd-t">Nova etapa</label><input class="input" id="sd-t" maxlength="200" placeholder="Adicionar etapa"><button class="btn btn-white" aria-label="Adicionar">${I.plus}</button></form>
    <div class="actions"><button class="btn btn-red" id="sd-save">Salvar ordem ${I.arrow}</button><button class="btn btn-ghost" id="sd-reset">Voltar ao padrão Elevate</button></div>`,
  (root, close) => {
    draw(root);
    const list = $('#sd-l', root);
    sortable(list, '.sd-item', (from, to) => { moveItem(items, from, to); draw(root); });
    list.oninput = (e) => { const i = e.target.dataset.i; if (i !== undefined) items[Number(i)] = e.target.value; };
    list.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b && confirm('Remover esta etapa do padrão?')) { items.splice(Number(b.dataset.rm), 1); draw(root); } };
    $('#sd-f', root).onsubmit = (e) => { e.preventDefault(); const v = $('#sd-t', root).value.trim(); if (!v) return; items.push(v); $('#sd-t', root).value = ''; draw(root); };
    $('#sd-reset', root).onclick = () => { if (!confirm('Voltar para as etapas padrão da Elevate?')) return; items.splice(0, items.length, ...CHECK_DEFAULTS[kind]); draw(root); };
    $('#sd-save', root).onclick = (e) => busy(e.currentTarget, async () => {
      const clean = items.map((t) => t.trim()).filter(Boolean);
      const data = structuredClone(state.settings || {});
      data.onb_checklist = { ...(data.onb_checklist || {}), [kind]: clean };
      try { state.settings = (await api.saveSettings(data)) || data; close(); toast('Etapas padrão salvas.'); after(); } catch (er) { toast(er.message); }
    });
  });
}

function checklistSheet(kind, s, row, after) {
  const canEdit = isManager() || (kind === 'cliente' && isReviewer()) || row.profile_id === state.me.id;
  const draw = (root) => {
    const done = row.items.filter((x) => x.done).length;
    $('#oc-p', root).textContent = `${done}/${row.items.length}`;
    $('#oc-bar', root).style.width = `${row.items.length ? (done / row.items.length) * 100 : 0}%`;
    $('#oc-l', root).innerHTML = row.items.map((x, i) => `<label class="ck-item ${x.done ? 'done' : ''}">${canEdit ? DRAG : ''}
      <input type="checkbox" data-i="${i}" ${x.done ? 'checked' : ''} ${canEdit ? '' : 'disabled'}><span class="box" aria-hidden="true"></span>
      <span class="txt">${esc(x.text)}${x.done && x.done_by ? `<small class="muted" style="display:block;font-size:11px">${esc(firstName(person(x.done_by).name))} · ${x.done_at ? new Date(x.done_at).toLocaleDateString('pt-BR') : ''}</small>` : ''}</span>
      ${canEdit ? `<button type="button" class="x" data-rm="${i}" aria-label="Remover item">${I.x}</button>` : ''}</label>`).join('');
  };
  const save = async () => { try { const r = await api.saveOnbChecklist(row); if (r?.id) row.id = r.id; } catch (er) { toast(er.message); } };
  openSheet(`
    <div class="sheet-head"><div><small class="muted">${kind === 'cliente' ? 'Entrada de cliente' : 'Entrada de funcionário'}</small><h2>${esc(s.name)}</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="ck-prog"><span id="oc-p"></span><div class="bar"><span class="f" id="oc-bar"></span></div></div>
    <div class="ck-list" id="oc-l"></div>
    ${canEdit ? `<form class="ck-add" id="oc-f"><label class="sr" for="oc-t">Novo item</label><input class="input" id="oc-t" maxlength="200" placeholder="Adicionar item"><button class="btn btn-white" aria-label="Adicionar">${I.plus}</button></form>` : ''}
    ${kind === 'cliente' && isReviewer() ? `<div class="actions"><button class="btn btn-red" id="oc-send">${I.send} Enviar formulário de onboarding</button></div>` : ''}`,
  (root, close) => {
    draw(root);
    if (!row.id) save();
    if (canEdit) sortable($('#oc-l', root), '.ck-item', (from, to) => { moveItem(row.items, from, to); draw(root); save(); });
    $('#oc-l', root).onchange = (e) => {
      const i = e.target.dataset.i; if (i === undefined) return;
      Object.assign(row.items[Number(i)], { done: e.target.checked, done_by: e.target.checked ? state.me.id : null, done_at: e.target.checked ? new Date().toISOString() : null });
      draw(root); save();
    };
    $('#oc-l', root).onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; e.preventDefault(); if (!confirm('Remover este item do checklist?')) return; row.items.splice(Number(b.dataset.rm), 1); draw(root); save(); };
    const f = $('#oc-f', root);
    if (f) f.onsubmit = (e) => { e.preventDefault(); const v = $('#oc-t', root).value.trim(); if (!v) return; row.items.push({ text: v, done: false }); $('#oc-t', root).value = ''; draw(root); save(); };
    const sd = $('#oc-send', root); if (sd) sd.onclick = () => { close(); sendSheet(s.id); };
    return () => after && after();
  });
}

export { sendSheet as onboardingSendSheet, builder as formBuilder, answersSheet as formAnswersSheet, fmtAnswer, exportOnb };

// Pesquisas de satisfação: modelos personalizados, link temporário por cliente e resultados
import { api } from './api.js';
import { I, state, $, esc, toast, clientName, clientColor, emptyBox, ago } from './ui.js';
import { onboardingSendSheet, formBuilder, formAnswersSheet, SURVEY_TEMPLATE } from './onboarding.js';

const isPesq = (x) => x?.kind === 'pesquisa';

export async function surveysPanel(box, rerender) {
  const [tplsAll, formsAll] = await Promise.all([api.onbTemplates().catch(() => []), api.onbForms().catch(() => [])]);
  const tpls = tplsAll.filter(isPesq);
  const forms = formsAll.filter(isPesq);
  const done = forms.filter((f) => f.status === 'concluido');
  const filter = state.surveyClient || '';
  const shown = forms.filter((f) => !filter || f.client_id === filter);

  // média de todas as perguntas de estrelas e NPS das notas de 0 a 10
  const stars = [], notas = [];
  done.filter((f) => !filter || f.client_id === filter).forEach((f) => f.steps.forEach((s) => s.questions.forEach((q) => {
    const v = f.answers?.[q.id];
    if (v === undefined || v === '' || v === null) return;
    if (q.type === 'estrelas') stars.push(Number(v));
    if (q.type === 'nota') notas.push(Number(v));
  })));
  const avg = stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : 0;
  const nps = notas.length ? Math.round(((notas.filter((n) => n >= 9).length - notas.filter((n) => n <= 6).length) / notas.length) * 100) : null;
  const rate = forms.length ? Math.round((done.length / forms.length) * 100) : 0;

  // resultado por pergunta (somando todas as respostas das pesquisas concluídas)
  const perQ = new Map();
  done.filter((f) => !filter || f.client_id === filter).forEach((f) => f.steps.forEach((s) => s.questions.forEach((q) => {
    if (!['estrelas', 'nota'].includes(q.type)) return;
    const v = f.answers?.[q.id]; if (v === undefined || v === '' || v === null) return;
    const k = `${q.type}|${q.label}`;
    if (!perQ.has(k)) perQ.set(k, { label: q.label, type: q.type, vals: [] });
    perQ.get(k).vals.push(Number(v));
  })));

  const stOf = (f) => (f.status === 'concluido' ? ['ok', 'Respondida'] : new Date(f.expires_at) < new Date() ? ['exp', 'Link expirado'] : ['env', 'Aguardando']);
  const fStars = (f) => { const v = []; f.steps.forEach((s) => s.questions.forEach((q) => { if (q.type === 'estrelas' && f.answers?.[q.id]) v.push(Number(f.answers[q.id])); })); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

  box.innerHTML = `
    <div class="section-title"><h2>Pesquisas de satisfação</h2><span class="ob-acts"><button class="btn btn-ghost btn-sm" id="sv-models" style="width:auto">${I.pencil} Modelos</button><button class="btn btn-red btn-sm" id="sv-send" style="width:auto">${I.send} Enviar pesquisa</button></span></div>
    <div class="cl-kpis">
      <div class="card kp"><small>Nota média</small><b>${stars.length ? avg.toFixed(1).replace('.', ',') : '—'}</b>${stars.length ? `<span class="stars-mini">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= Math.round(avg) ? 'on' : ''}">★</i>`).join('')}</span>` : '<small>de 5 estrelas</small>'}</div>
      <div class="card kp"><small>NPS</small><b>${nps === null ? '—' : nps}</b><small>${nps === null ? 'nota de 0 a 10' : nps >= 50 ? 'excelente' : nps >= 0 ? 'bom' : 'precisa de atenção'}</small></div>
      <div class="card kp"><small>Respondidas</small><b>${done.length}/${forms.length}</b><small>${rate}% de resposta</small></div>
    </div>
    <div class="sv-filter"><select class="input" id="sv-client" aria-label="Filtrar por cliente"><option value="">Todos os clientes</option>${state.clients.map((c) => `<option value="${c.id}" ${filter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    ${perQ.size ? `<section class="card chart-card rise" style="margin-top:10px"><h3>Por pergunta <small>média das respostas</small></h3>
      ${[...perQ.values()].map((x) => { const m = x.vals.reduce((a, b) => a + b, 0) / x.vals.length; const max = x.type === 'estrelas' ? 5 : 10; return `<div class="au-fn"><span>${esc(x.label)}</span><b>${m.toFixed(1).replace('.', ',')}/${max}</b><small>${x.vals.length}</small><div class="bar"><span class="f" style="width:${(m / max) * 100}%;background:var(--red)"></span></div></div>`; }).join('')}</section>` : ''}
    <div class="section-title"><h2>Enviadas</h2><span>${shown.length}</span></div>
    ${shown.length ? `<div class="list">${shown.map((f, i) => { const [k, l] = stOf(f); const sv = fStars(f); return `
      <button class="cl-task card rise ob-row" style="--i:${i}" data-f="${f.id}">
        <span class="client-logo cl-logo" style="width:40px;height:40px;--cc:${clientColor(state.clients.find((c) => c.id === f.client_id)) || 'var(--line-hi)'}"><b style="font-size:12px">${esc((clientName(f.client_id) || '?').slice(0, 2).toUpperCase())}</b></span>
        <span class="info"><b>${esc(clientName(f.client_id) || 'Cliente removido')}</b><small>${esc(f.name)} · enviada ${ago(f.created_at)}</small></span>
        ${sv !== null ? `<span class="stars-mini">${[1, 2, 3, 4, 5].map((kk) => `<i class="${kk <= Math.round(sv) ? 'on' : ''}">★</i>`).join('')}</span>` : ''}
        <span class="ob-st s-${k}">${l}</span></button>`; }).join('')}</div>` : emptyBox('Nenhuma pesquisa enviada ainda.<br>Crie um modelo com as suas perguntas e envie o link para o cliente.')}`;

  $('#sv-send', box).onclick = () => onboardingSendSheet(state.surveyClient || '', 'pesquisa', rerender);
  $('#sv-client', box).onchange = (e) => { state.surveyClient = e.target.value; rerender(); };
  $('#sv-models', box).onclick = () => modelsSheet(tpls, rerender);
  box.querySelector('.list')?.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) formAnswersSheet(forms.find((f) => f.id === b.dataset.f), rerender); });
}

function modelsSheet(tpls, rerender) {
  const open = (t) => formBuilder(t, rerender);
  import('./ui.js').then(({ openSheet }) => openSheet(`
    <div class="sheet-head"><div><small class="muted">Pesquisas de satisfação</small><h2>Modelos</h2></div><button class="icon-btn" data-close aria-label="Fechar">${I.x}</button></div>
    <div class="ob-exp"><button class="btn btn-white btn-sm" id="pm-base">${I.spark} Usar o modelo Elevate</button><button class="btn btn-red btn-sm" id="pm-new">${I.plus} Criar do zero</button></div>
    <div class="list">${tpls.map((t) => `<div class="card ob-tpl"><b>${esc(t.name)}</b><small>${t.steps.length} tela${t.steps.length > 1 ? 's' : ''} · ${t.steps.reduce((a, s) => a + s.questions.length, 0)} perguntas</small>
      <div class="ob-tpl-a"><button class="btn btn-white btn-sm" data-ed="${t.id}">${I.pencil} Editar</button><button class="btn btn-ghost btn-sm" data-dup="${t.id}">Duplicar</button><button class="icon-btn" data-del="${t.id}" aria-label="Excluir modelo">${I.trash}</button></div></div>`).join('') || '<p class="muted" style="font-size:13px">Nenhum modelo ainda. O modelo Elevate tem nota em estrelas, nota de 0 a 10 e espaço para comentários.</p>'}</div>`,
  (root, close) => {
    $('#pm-base', root).onclick = () => { close(); open(SURVEY_TEMPLATE()); };
    $('#pm-new', root).onclick = () => { close(); open({ kind: 'pesquisa', name: 'Nova pesquisa', description: '', consent_text: '', steps: [{ title: 'Sua opinião', questions: [{ id: Math.random().toString(36).slice(2, 9), label: 'Qual nota você dá para o nosso trabalho?', type: 'estrelas', required: true, options: [] }] }] }); };
    root.querySelector('.list').onclick = async (e) => {
      const ed = e.target.closest('[data-ed]'); if (ed) { close(); return open(structuredClone(tpls.find((t) => t.id === ed.dataset.ed))); }
      const du = e.target.closest('[data-dup]'); if (du) { const t = structuredClone(tpls.find((x) => x.id === du.dataset.dup)); delete t.id; t.name += ' (cópia)'; close(); return open(t); }
      const de = e.target.closest('[data-del]');
      if (de && confirm('Excluir este modelo de pesquisa? As pesquisas já enviadas e as respostas continuam salvas.')) { try { await api.deleteOnbTemplate(de.dataset.del); close(); toast('Modelo excluído.'); rerender(); } catch (er) { toast(er.message); } }
    };
  }));
}

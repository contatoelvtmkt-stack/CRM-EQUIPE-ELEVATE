// Página pública do onboarding (cliente sem login): etapas com perguntas, salva a cada etapa e termina com o aceite
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { DEFAULT_TEMPLATE, SURVEY_TEMPLATE } from './onb-modelo.js';

const qs = new URLSearchParams(location.search);
const TOKEN = (qs.get('t') || '').trim();
const DEMO = qs.has('demo');
const $ = (s, r = document) => r.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sb = DEMO ? null : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path d="M20 12H5M11 6l-6 6 6 6"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8-8a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4l7.3-7.3"/></svg>';

function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3000); }

async function load() {
  if (DEMO) { const t = qs.has('pesquisa') ? SURVEY_TEMPLATE() : DEFAULT_TEMPLATE(); return { state: 'aberto', ...t, answers: {}, current_step: 0, client: { name: 'Café Grão' }, company: {} }; }
  const { data, error } = await sb.rpc('get_onboarding', { p_token: TOKEN });
  if (error) throw new Error(error.message);
  return data;
}
async function save(answers, step, finish = false, name = null) {
  if (DEMO) { await new Promise((r) => setTimeout(r, 300)); return; }
  const { error } = await sb.rpc('save_onboarding', { p_token: TOKEN, p_answers: answers, p_step: step, p_finish: finish, p_consent_name: name });
  if (error) throw new Error(error.message.replace(/^.*?: /, ''));
}
async function upload(file) {
  if (DEMO) return { name: file.name, url: URL.createObjectURL(file) };
  const safe = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
  const path = `onboarding/${TOKEN}/${Date.now()}-${safe}`;
  const { error } = await sb.storage.from('anexos').upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return { name: file.name, url: sb.storage.from('anexos').getPublicUrl(path).data.publicUrl };
}

let D, step = 0;
const answers = {};
const header = () => `<header class="ap-head rise">
  <div class="ap-brand"><span class="ap-logo">${D.client?.logo_url ? `<img src="${esc(D.client.logo_url)}" alt="">` : `<b>${esc((D.client?.name || 'EL').slice(0, 2).toUpperCase())}</b>`}</span>
  <div><small>${esc(D.name || 'Onboarding')}</small><h1>${esc(D.client?.name || '')}</h1></div></div>
  <span class="ap-by">por <img src="${esc(D.company?.logo_url || 'assets/img/logo.svg')}" alt="${esc(D.company?.name || 'Elevate')}"></span></header>`;

function field(q) {
  const v = answers[q.id];
  const req = q.required ? ' <span class="red">*</span>' : '';
  const id = `q-${q.id}`;
  const lbl = `<label for="${id}" class="ob-q">${esc(q.label)}${req}</label>`;
  if (q.type === 'estrelas') return `<fieldset class="field ob-rate" data-q="${q.id}" data-kind="estrelas"><legend class="ob-q">${esc(q.label)}${req}</legend>
      <div class="ob-stars" role="radiogroup">${[1, 2, 3, 4, 5].map((n) => `<label class="${Number(v) >= n ? 'on' : ''}"><input type="radio" name="${id}" value="${n}" ${Number(v) === n ? 'checked' : ''}><span aria-hidden="true">★</span><i class="sr">${n} estrela${n > 1 ? 's' : ''}</i></label>`).join('')}</div></fieldset>`;
  if (q.type === 'nota') return `<fieldset class="field ob-rate" data-q="${q.id}" data-kind="nota"><legend class="ob-q">${esc(q.label)}${req}</legend>
      <div class="ob-nps">${[...Array(11)].map((_, n) => `<label class="${String(v) === String(n) ? 'on' : ''}"><input type="radio" name="${id}" value="${n}" ${String(v) === String(n) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <div class="ob-nps-l"><small>Nada provável</small><small>Muito provável</small></div></fieldset>`;
  switch (q.type) {
    case 'longo': return `<div class="field">${lbl}<textarea class="input" id="${id}" data-q="${q.id}" rows="4" maxlength="5000">${esc(v || '')}</textarea></div>`;
    case 'escolha': case 'multipla': {
      const multi = q.type === 'multipla'; const sel = new Set(Array.isArray(v) ? v : v ? [v] : []);
      return `<fieldset class="field ob-opts" data-q="${q.id}" data-multi="${multi}"><legend class="ob-q">${esc(q.label)}${req}${multi ? ' <small class="muted">(pode escolher mais de uma)</small>' : ''}</legend>
        ${q.options.map((o) => `<label class="ob-opt ${sel.has(o) ? 'on' : ''}"><input type="${multi ? 'checkbox' : 'radio'}" name="${id}" value="${esc(o)}" ${sel.has(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</fieldset>`;
    }
    case 'arquivo': {
      const files = Array.isArray(v) ? v : [];
      return `<div class="field">${lbl}<div class="ob-files" data-q="${q.id}">${files.map((f, i) => `<span class="ob-file">${CLIP}<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)}</a><button type="button" data-rmf="${q.id}:${i}" aria-label="Remover">×</button></span>`).join('')}</div>
        <label class="btn btn-ghost ob-up">${CLIP} Enviar arquivo<input type="file" id="${id}" data-up="${q.id}" multiple hidden accept="image/*,.pdf,.ai,.eps,.svg,.zip,.psd,.cdr"></label></div>`;
    }
    default: {
      const type = { email: 'email', telefone: 'tel', data: 'date' }[q.type] || 'text';
      return `<div class="field">${lbl}<input class="input" id="${id}" data-q="${q.id}" type="${type}" ${type === 'tel' ? 'inputmode="tel"' : ''} maxlength="500" value="${esc(v || '')}"></div>`;
    }
  }
}

function collect() {
  document.querySelectorAll('[data-q]').forEach((el) => {
    const id = el.dataset.q;
    if (el.classList.contains('ob-rate')) { const c = el.querySelector('input:checked'); if (c) answers[id] = Number(c.value); return; }
    if (el.classList.contains('ob-opts')) {
      const vals = [...el.querySelectorAll('input:checked')].map((i) => i.value);
      answers[id] = el.dataset.multi === 'true' ? vals : (vals[0] || '');
    } else if (el.classList.contains('ob-files')) { /* já guardado ao enviar */ } else answers[id] = el.value.trim();
  });
}
const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

function render() {
  const steps = D.steps;
  const hasConsent = !!String(D.consent_text || '').trim();
  const total = steps.length + (hasConsent ? 1 : 0);
  const isConsent = hasConsent && step >= steps.length;
  const isLast = !hasConsent && step === steps.length - 1;
  const pct = Math.round((step / total) * 100);
  $('#ap').innerHTML = `${header()}
    <main class="ob-main rise">
      <div class="ob-progress"><div class="ob-steps">${[...steps.map((s) => s.title), ...(hasConsent ? ['Concordar'] : [])].map((t, i) => `<i class="${i < step ? 'on' : i === step ? 'cur' : ''}" title="${esc(t)}"></i>`).join('')}</div>
        <span>Etapa ${Math.min(step + 1, total)} de ${total} · ${pct}%</span></div>
      <section class="card glow ob-card">
        ${isConsent ? `<h2>Quase lá!</h2><p class="ob-sub">Leia e concorde para finalizar.</p>
          <div class="ob-consent">${esc(D.consent_text).replace(/\n/g, '<br>')}</div>
          <label class="ob-agree"><input type="checkbox" id="ob-ok"><span>Li e concordo com o uso das informações.</span></label>
          <div class="field"><label for="ob-name" class="ob-q">Seu nome completo <span class="red">*</span></label><input class="input" id="ob-name" maxlength="120" autocomplete="name"></div>`
        : `<h2>${esc(steps[step].title)}</h2><p class="ob-sub">${step === 0 ? (D.kind === 'pesquisa' ? `Olá, ${esc(D.client?.name || '')}! Sua opinião ajuda a Elevate a melhorar. Leva 1 minuto.` : `Olá, ${esc(D.client?.name || '')}! Leva poucos minutos. Suas respostas ficam salvas a cada etapa.`) : 'Suas respostas ficam salvas a cada etapa.'}</p>
          ${steps[step].questions.map(field).join('')}`}
        <p class="err" id="ob-err"></p>
        <div class="ob-nav">${step ? `<button class="btn btn-ghost" id="ob-back">${BACK} Voltar</button>` : '<span></span>'}
          <button class="btn btn-red" id="ob-next">${isConsent || isLast ? (D.kind === 'pesquisa' ? 'Enviar respostas' : 'Finalizar onboarding') : 'Próxima etapa'} ${ARROW}</button></div>
      </section>
    </main>`;
  window.scrollTo(0, 0);
  const card = $('.ob-card');
  card.addEventListener('change', async (e) => {
    const rt = e.target.closest('.ob-rate');
    if (rt) { const val = Number(e.target.value); rt.querySelectorAll('label').forEach((l) => { const n = Number(l.querySelector('input').value); l.classList.toggle('on', rt.dataset.kind === 'estrelas' ? n <= val : n === val); }); }
    const o = e.target.closest('.ob-opt'); if (o) { const fs = o.closest('.ob-opts'); fs.querySelectorAll('.ob-opt').forEach((x) => x.classList.toggle('on', x.querySelector('input').checked)); }
    const up = e.target.dataset.up;
    if (up) {
      const files = [...e.target.files]; e.target.value = '';
      for (const f of files) {
        if (f.size > 25 * 1024 * 1024) { toast(`${f.name} passa de 25 MB.`); continue; }
        toast(`Enviando ${f.name}…`);
        try { const r = await upload(f); answers[up] = [...(Array.isArray(answers[up]) ? answers[up] : []), r]; } catch (er) { toast(er.message); }
      }
      collect(); render();
    }
  });
  card.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rmf]');
    if (rm) { const [qid, i] = rm.dataset.rmf.split(':'); answers[qid].splice(Number(i), 1); collect(); render(); }
  });
  const back = $('#ob-back'); if (back) back.onclick = () => { collect(); step--; render(); };
  $('#ob-next').onclick = async (e) => {
    const btn = e.currentTarget;
    $('#ob-err').textContent = '';
    if (isConsent) {
      const name = $('#ob-name').value.trim();
      if (!$('#ob-ok').checked) return ($('#ob-err').textContent = 'Marque que você concorda para finalizar.');
      if (name.length < 3) return ($('#ob-err').textContent = 'Escreva seu nome completo.');
      btn.disabled = true; btn.classList.add('loading');
      try { await save(answers, step, true, name); done(name); } catch (er) { $('#ob-err').textContent = er.message; btn.disabled = false; btn.classList.remove('loading'); }
      return;
    }
    collect();
    const miss = steps[step].questions.filter((qq) => qq.required && empty(answers[qq.id]));
    if (miss.length) { $('#ob-err').textContent = `Responda: ${miss.map((m) => m.label).join(' · ')}`; return; }
    const part = Object.fromEntries(steps[step].questions.map((qq) => [qq.id, answers[qq.id] ?? '']));
    btn.disabled = true; btn.classList.add('loading');
    if (isLast) { try { await save(part, step + 1, true, null); done(''); } catch (er) { $('#ob-err').textContent = er.message; btn.disabled = false; btn.classList.remove('loading'); } return; }
    try { await save(part, step + 1); step++; render(); } catch (er) { $('#ob-err').textContent = er.message; btn.disabled = false; btn.classList.remove('loading'); }
  };
}

function done(name) {
  $('#ap').innerHTML = `${header()}<main class="ap-done rise"><span class="ap-done-ic ok">${CHECK}</span>
    <h2>Obrigado${name ? ', ' + esc(name.split(' ')[0]) : ''}!</h2><p>${D.kind === 'pesquisa' ? `Recebemos a sua avaliação. Ela ajuda a equipe ${esc(D.company?.name || 'Elevate')} a melhorar cada vez mais.` : `Recebemos o seu onboarding. A equipe ${esc(D.company?.name || 'Elevate')} já tem tudo o que precisa para começar.`}</p></main>`;
}
function statusScreen(kind) {
  const msgs = {
    invalido: ['Link não encontrado', 'Confira se o endereço foi copiado inteiro, ou peça um novo link para a equipe Elevate.'],
    expirado: ['Este link expirou', 'Peça um novo link de onboarding para a equipe Elevate.'],
    concluido: ['Onboarding já enviado', 'Este formulário já foi finalizado. Obrigado! Se precisar mudar algo, fale com a equipe Elevate.']
  };
  const [h, p] = msgs[kind] || msgs.invalido;
  $('#ap').innerHTML = `<header class="ap-head"><span></span><span class="ap-by">por <img src="assets/img/logo.svg" alt="Elevate"></span></header>
    <main class="ap-done rise"><span class="ap-done-ic ${kind === 'concluido' ? 'ok' : ''}">${kind === 'concluido' ? CHECK : '!'}</span><h2>${h}</h2><p>${p}</p></main>`;
}

(async () => {
  if (!TOKEN && !DEMO) return statusScreen('invalido');
  try {
    D = await load();
    if (!D || D.state !== 'aberto') return statusScreen(D?.state);
    Object.assign(answers, D.answers || {});
    step = Math.min(D.current_step || 0, D.steps.length);
    render();
  } catch (e) { statusScreen('invalido'); toast(e.message); }
})();

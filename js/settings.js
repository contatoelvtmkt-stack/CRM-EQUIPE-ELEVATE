// Configurações (só o administrador): pessoas e funções, acessos, menus, recursos e empresa
import { api } from './api.js';
import {
  I, ROLES, state, $, esc, face, toast, busy, firstName, emptyBox,
  PERM_DEFAULTS, FEATURE_DEFAULTS
} from './ui.js';
import { memberSheet } from './views.js';

const view = () => document.getElementById('view');
const TEAM_ROLES = ['gestora', 'designer_editor', 'social_media', 'trafego'];

// o que cada permissão libera (o admin sempre tem todas)
const PERMS = [
  ['manager', 'Gestão da equipe', 'Equipe e clientes, Energia do time, criar tarefas para outras pessoas e revisar o que cada um marcou.'],
  ['reviewer', 'Produção e aprovação', 'Kanban, Relatórios, Satisfação, aprovar peças, enviar ao cliente e agendar posts.'],
  ['ads', 'Anúncios', 'Saldos das contas de anúncios e alertas de saldo baixo.']
];
// menus que podem ser escondidos por função (e a permissão que cada um exige)
const MENUS = [
  ['fluxo', 'Kanban', 'reviewer'], ['posts', 'Agendar posts', 'reviewer'], ['relatorios', 'Relatórios', 'reviewer'], ['satisfacao', 'Satisfação', 'reviewer'],
  ['agenda', 'Agenda', null], ['clientes', 'Clientes', null], ['redes', 'Redes conectadas', 'reviewer'], ['automacoes', 'Automações', 'reviewer'], ['onboarding', 'Onboarding', null],
  ['ranking', 'Ranking', null], ['chat', 'Chat da equipe', null], ['energia', 'Energia do time', 'manager'],
  ['saldos', 'Saldos de anúncios', 'ads'], ['equipe', 'Equipe e clientes', 'manager']
];
const FEATURES = [
  ['ia_jeremias', 'Jeremias IA', 'Assistente no canto da tela para tirar dúvidas, criar textos e explicar métricas.'],
  ['publicacao_auto', 'Publicação automática no Instagram', 'Campos de publicação nas tarefas e botões "Confirmar agendamento" e "Publicar agora".'],
  ['alerta_saldo', 'Alerta de saldo baixo', 'Aviso na tela quando uma conta de anúncios fica abaixo do limite.'],
  ['ranking', 'Ranking e estrelas', 'Menu Ranking com as estrelas de cada pessoa.'],
  ['chat_midia', 'Fotos e vídeos no chat', 'Permite anexar fotos e vídeos no Chat da equipe.'],
  ['lembrete_jeremias', 'Lembrete do Jeremias', '"Tudo certo com as demandas?" para quem não é gestão.']
];

let tab = 'pessoas';
let draft = null;
const clone = (o) => JSON.parse(JSON.stringify(o || {}));

export async function viewConfig(t) {
  if (state.me.role !== 'admin') { view().innerHTML = emptyBox('Só o administrador acessa as configurações.'); return; }
  if (t) tab = t;
  draft = clone(state.settings);
  view().innerHTML = `
    <header class="top rise"><button class="av-frame" data-acct aria-haspopup="menu" aria-label="Sua conta">${face(state.me, 46)}</button>
      <div class="hello"><small>Controle total da plataforma</small><h1>Configurações</h1></div></header>
    <div class="page">
      <div class="tabs rise" id="cfg-tabs">${[['pessoas', 'Pessoas e funções'], ['acessos', 'Acessos e menus'], ['recursos', 'Recursos'], ['empresa', 'Empresa']]
        .map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="cfg-body" style="margin-top:16px"></div>
    </div>`;
  $('#cfg-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) viewConfig(b.dataset.t); };
  await ({ pessoas: tabPessoas, acessos: tabAcessos, recursos: tabRecursos, empresa: tabEmpresa })[tab]();
}

async function save(msg = 'Configurações salvas.') {
  const saved = await api.saveSettings(draft);
  state.settings = saved || draft;
  toast(msg);
  state.render();
}
const saveBar = (id = 'cfg-save') => `<div class="cfg-save"><button class="btn btn-red" id="${id}">Salvar alterações ${I.arrow}</button></div>`;

// ---------- Pessoas e funções ----------
async function tabPessoas() {
  const people = await api.allProfiles();
  const roleSel = (p) => `<select class="input cfg-role" data-role="${p.id}" aria-label="Função de ${esc(p.name)}" ${p.id === state.me.id ? 'title="Sua própria função"' : ''}>
    ${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  const pend = people.filter((p) => p.role === 'pendente');
  $('#cfg-body').innerHTML = `
    ${pend.length ? `<div class="card cfg-note rise"><b>${pend.length} ${pend.length === 1 ? 'pessoa aguardando' : 'pessoas aguardando'} função</b><small>Escolha a função para liberar o acesso.</small></div>` : ''}
    <div class="section-title"><h2>Pessoas</h2><button class="btn btn-white btn-sm" id="cfg-add" style="width:auto">${I.plus} Adicionar pessoa</button></div>
    <div class="cfg-people">${people.map((p, i) => `
      <div class="card cfg-person rise ${p.active === false ? 'off' : ''}" style="--i:${i}">
        ${face(p, 40)}
        <div class="info"><b>${esc(p.name)}${p.id === state.me.id ? ' <small>(você)</small>' : ''}</b><small>${esc(p.email || '')}${p.active === false ? ' · acesso desativado' : ''}</small></div>
        ${roleSel(p)}
        <button class="icon-btn" data-edit="${p.id}" aria-label="Editar ${esc(p.name)}">${I.pencil}</button>
      </div>`).join('')}</div>`;
  $('#cfg-add').onclick = () => memberSheet(null, () => viewConfig('pessoas'));
  $('#cfg-body').onclick = (e) => {
    const b = e.target.closest('[data-edit]'); if (!b) return;
    memberSheet(people.find((p) => p.id === b.dataset.edit), () => viewConfig('pessoas'));
  };
  $('#cfg-body').onchange = async (e) => {
    const s = e.target.closest('[data-role]'); if (!s) return;
    const p = people.find((x) => x.id === s.dataset.role);
    const prev = p.role;
    try {
      await api.setMember(p.id, p.name, s.value);
      p.role = s.value; toast(`${firstName(p.name)} agora é ${ROLES[s.value]}.`);
      state.people = await api.profiles();
      if (p.id === state.me.id) { state.me = await api.me(); state.render(); }
    } catch (er) { s.value = prev; toast(er.message); }
  };
}

// ---------- Acessos e menus ----------
function tabAcessos() {
  draft.perms = draft.perms || {};
  draft.menus = draft.menus || {};
  const has = (key, role) => (Array.isArray(draft.perms[key]) ? draft.perms[key] : PERM_DEFAULTS[key]).includes(role);
  const draw = () => {
    $('#cfg-body').innerHTML = `
      <div class="section-title"><h2>Acessos por função</h2><span>o administrador tem acesso a tudo</span></div>
      <div class="card cfg-matrix rise"><div class="mx-scroll"><table>
        <thead><tr><th>Permissão</th>${TEAM_ROLES.map((r) => `<th>${ROLES[r]}</th>`).join('')}</tr></thead>
        <tbody>${PERMS.map(([k, l, d]) => `<tr><td><b>${l}</b><small>${d}</small></td>${TEAM_ROLES.map((r) => `<td><label class="ck"><input type="checkbox" data-perm="${k}" data-r="${r}" ${has(k, r) ? 'checked' : ''}><span aria-hidden="true"></span><i class="sr">${l} para ${ROLES[r]}</i></label></td>`).join('')}</tr>`).join('')}
          <tr><td><b>Financeiro</b><small>Faturamento, custos, planos e valores. Fica só com o administrador.</small></td>${TEAM_ROLES.map(() => '<td><span class="muted" title="Só o administrador">—</span></td>').join('')}</tr>
        </tbody></table></div></div>

      <div class="section-title" style="margin-top:22px"><h2>Menus visíveis</h2><span>esconda o que cada função não precisa ver</span></div>
      <div class="card cfg-matrix rise"><div class="mx-scroll"><table>
        <thead><tr><th>Menu</th>${TEAM_ROLES.map((r) => `<th>${ROLES[r]}</th>`).join('')}</tr></thead>
        <tbody>${MENUS.map(([k, l, need]) => `<tr><td><b>${l}</b>${need ? `<small>exige: ${PERMS.find((p) => p[0] === need)[1]}</small>` : ''}</td>${TEAM_ROLES.map((r) => {
          const allowed = !need || has(need, r);
          const vis = allowed && !(draft.menus[r] || []).includes(k);
          return `<td><label class="ck ${allowed ? '' : 'dis'}" title="${allowed ? '' : 'Libere a permissão acima primeiro'}"><input type="checkbox" data-menu="${k}" data-r="${r}" ${vis ? 'checked' : ''} ${allowed ? '' : 'disabled'}><span aria-hidden="true"></span><i class="sr">${l} para ${ROLES[r]}</i></label></td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div></div>
      <p class="muted cfg-hint">Hoje, Painel, Chat e Perfil ficam sempre disponíveis. As permissões valem também no banco de dados: quem não tem acesso não consegue ver os dados, mesmo por fora do CRM.</p>
      ${saveBar()}`;
    $('#cfg-save').onclick = (e) => busy(e.currentTarget, () => save('Acessos salvos.').catch((er) => toast(er.message)));
  };
  draw();
  $('#cfg-body').onchange = (e) => {
    const c = e.target;
    if (c.dataset.perm) {
      const k = c.dataset.perm;
      const cur = new Set(Array.isArray(draft.perms[k]) ? draft.perms[k] : PERM_DEFAULTS[k]);
      if (c.checked) cur.add(c.dataset.r); else cur.delete(c.dataset.r);
      cur.add('admin');
      draft.perms[k] = [...cur];
      draw();
    } else if (c.dataset.menu) {
      const r = c.dataset.r, k = c.dataset.menu;
      const hid = new Set(draft.menus[r] || []);
      if (c.checked) hid.delete(k); else hid.add(k);
      draft.menus[r] = [...hid];
    }
  };
}

// ---------- Recursos ----------
function tabRecursos() {
  draft.features = { ...FEATURE_DEFAULTS, ...(draft.features || {}) };
  $('#cfg-body').innerHTML = `
    <div class="section-title"><h2>Recursos da plataforma</h2><span>ligue e desligue para toda a equipe</span></div>
    <div class="cfg-feats">${FEATURES.map(([k, l, d], i) => `
      <label class="card cfg-feat rise" style="--i:${i}">
        <span class="info"><b>${l}</b><small>${d}</small></span>
        <span class="sw"><input type="checkbox" data-f="${k}" ${draft.features[k] ? 'checked' : ''}><i aria-hidden="true"></i></span>
      </label>`).join('')}
      <div class="card cfg-feat rise">
        <span class="info"><b>Frequência do lembrete do Jeremias</b><small>De quanto em quanto tempo ele pergunta como estão as demandas.</small></span>
        <select class="input" id="cfg-min" style="width:auto">${[[60, '1 hora'], [120, '2 horas'], [180, '3 horas'], [240, '4 horas']].map(([v, l]) => `<option value="${v}" ${Number(draft.features.lembrete_min) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
    </div>
    ${saveBar()}`;
  $('#cfg-body').onchange = (e) => {
    if (e.target.dataset.f) draft.features[e.target.dataset.f] = e.target.checked;
    if (e.target.id === 'cfg-min') draft.features.lembrete_min = Number(e.target.value);
  };
  $('#cfg-save').onclick = (e) => busy(e.currentTarget, () => save('Recursos salvos.').catch((er) => toast(er.message)));
}

// ---------- Empresa ----------
function tabEmpresa() {
  draft.company = draft.company || {};
  const c = draft.company;
  $('#cfg-body').innerHTML = `
    <div class="section-title"><h2>Dados da empresa</h2><span>aparecem no menu e nas mensagens para clientes</span></div>
    <div class="card rise" style="padding:18px">
      <div class="cfg-logo">
        <span class="cfg-logo-prev">${c.logo_url ? `<img src="${esc(c.logo_url)}" alt="Logo atual">` : '<img src="assets/img/logo.svg" alt="Logo padrão da Elevate">'}</span>
        <div style="display:grid;gap:8px">
          <label class="btn btn-white btn-sm" style="width:auto">${I.image} Trocar logo<input type="file" id="cfg-logo" accept="image/*" hidden></label>
          ${c.logo_url ? '<button class="btn btn-ghost btn-sm" id="cfg-logo-rm" style="width:auto">Voltar ao logo padrão</button>' : ''}
          <small class="muted">Use uma imagem de fundo transparente (PNG ou SVG).</small>
        </div>
      </div>
      <div class="field" style="margin-top:16px"><label for="cfg-name">Nome da empresa</label><input class="input" id="cfg-name" value="${esc(c.name || 'Elevate')}" maxlength="80"></div>
      <div class="row2">
        <div class="field"><label for="cfg-wa">WhatsApp de contato</label><input class="input" id="cfg-wa" value="${esc(c.whatsapp || '')}" placeholder="(11) 90000-0000" inputmode="tel"></div>
        <div class="field"><label for="cfg-mail">E-mail de contato</label><input class="input" id="cfg-mail" type="email" value="${esc(c.email || '')}" placeholder="contato@empresa.com"></div>
      </div>
    </div>
    ${saveBar()}`;
  $('#cfg-logo').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Enviando logo…'); c.logo_url = await api.uploadCompanyLogo(f); tabEmpresa(); toast('Logo carregado. Clique em Salvar.'); } catch (er) { toast(er.message); }
  };
  const rm = $('#cfg-logo-rm'); if (rm) rm.onclick = () => { delete c.logo_url; tabEmpresa(); };
  $('#cfg-save').onclick = (e) => {
    c.name = $('#cfg-name').value.trim() || 'Elevate';
    c.whatsapp = $('#cfg-wa').value.trim();
    c.email = $('#cfg-mail').value.trim();
    busy(e.currentTarget, () => save('Dados da empresa salvos.').catch((er) => toast(er.message)));
  };
}


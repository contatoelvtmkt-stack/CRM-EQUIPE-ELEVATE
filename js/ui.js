import { todayBR, addDays } from './api.js';
import { avatarSVG } from './avatars.js';

// ---------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------
export const BASE_ROLES = {
  admin: 'Administrador', gestora: 'Gestora de projetos', designer_editor: 'Designer / Editor', editor_filmmaker: 'Editor / Filmmaker',
  social_media: 'Social media', trafego: 'Gestor de tráfego', pendente: 'Aguardando cargo'
};
export const ROLES = { ...BASE_ROLES };
// funções criadas pelo administrador (Configurações → Pessoas e funções)
export function applyCustomRoles(settings) {
  Object.keys(ROLES).forEach((k) => { if (!(k in BASE_ROLES)) delete ROLES[k]; });
  const pend = ROLES.pendente; delete ROLES.pendente;
  (settings?.roles || []).forEach((r) => { if (r?.key && r?.label && !(r.key in BASE_ROLES)) ROLES[r.key] = r.label; });
  ROLES.pendente = pend;
}
export const teamRoles = () => Object.keys(ROLES).filter((k) => k !== 'admin' && k !== 'pendente');
export const PRIOS = { baixa: 'Baixa', media: 'Média', alta: 'Alta', urgente: 'Urgente' };
export const PRIO_ORDER = { urgente: 0, alta: 1, media: 2, baixa: 3 };
export const STATUS = {
  pendente: 'A marcar', finalizada: 'Finalizada', incompleta: 'Incompleta',
  nao_realizada: 'Não realizada', em_alteracao: 'Em alteração'
};
export const STAGES = [
  ['a_fazer', 'A fazer'], ['em_producao', 'Em produção'], ['revisao_interna', 'Revisão interna'], ['em_alteracao', 'Em alteração'],
  ['revisao_cliente', 'Revisão do cliente'], ['agendamento', 'Agendamento'], ['concluido', 'Concluído']
];
export const STAGE = Object.fromEntries(STAGES);
export const FORMATS = { feed: 'Feed', carrossel: 'Carrossel', reels: 'Reels', story: 'Story' };
// data e hora da postagem
const pad = (n) => String(n).padStart(2, '0');
export const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
export const fmtPost = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getDate()} ${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][d.getMonth()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// cores dos status (as mesmas no gráfico, na barra e na legenda)
export const SWATCH = {
  finalizada: 'var(--white)', incompleta: '#cc0000', nao_realizada: 'var(--tex)',
  em_alteracao: 'var(--tex-w)', pendente: 'var(--muted-2)'
};

// traço arredondado e cantos suaves: os ícones são do dia a dia; o quadrado fica para a identidade (cards, botões)
const p = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d.replace(/<rect (?![^>]*rx=)/g, '<rect rx="2.5" ')}</svg>`;
export const I = {
  home: p('<path d="M4 10.5 12 4l8 6.5V20H4z"/><path d="M10 20v-6h4v6"/>'),
  chart: p('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  team: p('<rect x="3" y="4" width="7" height="7"/><rect x="14" y="4" width="7" height="7"/><path d="M2 20c0-3 2-5 4.5-5S11 17 11 20M13 20c0-3 2-5 4.5-5S22 17 22 20"/>'),
  trophy: p('<path d="M7 4h10v6a5 5 0 0 1-10 0z"/><path d="M7 6H3v2a4 4 0 0 0 4 4M17 6h4v2a4 4 0 0 1-4 4M12 15v4M8 20h8"/>'),
  user: p('<circle cx="12" cy="7.5" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>'),
  flow: p('<rect x="3" y="4" width="5" height="16"/><rect x="10" y="4" width="5" height="10"/><rect x="17" y="4" width="4" height="6"/>'),
  chat: p('<path d="M3 4h18v13H8l-5 4z"/><path d="M7 9h10M7 13h6"/>'),
  bolt: p('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  more: p('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>'),
  star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  arrow: p('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  back: p('<path d="M20 12H5M11 6l-6 6 6 6"/>'),
  out: p('<path d="M14 4H4v16h10M10 12h11M17 8l4 4-4 4"/>'),
  sun: p('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: p('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
  gear: p('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  down: p('<path d="M6 9l6 6 6-6"/>'),
  trash: p('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  spark: p('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
  info: p('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  search: p('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>'),
  link: p('<path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.6-1.6"/>'),
  flag: p('<path d="M5 21V4h11l-1.5 4L16 12H5"/>'),
  lines: p('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  chev: p('<path d="m6 9 6 6 6-6"/>'),
  board: p('<rect x="3" y="4" width="5" height="16"/><rect x="10" y="4" width="5" height="10"/><rect x="17" y="4" width="4" height="13"/>'),
  clip: p('<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8-8a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4l7.3-7.3"/>'),
  file: p('<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5"/>'),
  image: p('<rect x="3" y="4" width="18" height="16"/><path d="M3 16l5-5 4 4 3-3 6 6"/><rect x="15" y="7" width="3" height="3"/>'),
  copy: p('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  camera: p('<path d="M3 8a1 1 0 0 1 1-1h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><circle cx="12" cy="13" r="3.5"/>'),
  send: p('<path d="M3 11 21 3l-6 18-3-8z"/><path d="M12 13 21 3"/>'),
  building: p('<rect x="4" y="3" width="16" height="18"/><path d="M8 7h2M14 7h2M8 11h2M14 11h2M10 21v-4h4v4"/>'),
  crown: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 7l5 4 4-7 4 7 5-4-2 12H5z"/></svg>',
  clock: p('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  insta: p('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 6.5h.5"/>'),
  pencil: p('<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="M14 6l4 4"/>'),
  cash: p('<rect x="2" y="6" width="20" height="12"/><rect x="9" y="9" width="6" height="6"/><path d="M5 9v6M19 9v6"/>'),
  wallet: p('<path d="M3 6h16v14H3z"/><path d="M3 6l12-3v3"/><rect x="14" y="11" width="7" height="4"/>'),
  refresh: p('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>'),
  alert: p('<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18v.5"/>'),
  report: p('<path d="M5 3h10l4 4v14H5z"/><path d="M9 17v-3M12 17v-6M15 17v-4"/>'),
  calendar: p('<rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/>')
};

// ---------------------------------------------------------------------
// Estado compartilhado
// ---------------------------------------------------------------------
export const state = {
  me: null, people: [], clients: [], tab: 'visao',
  date: todayBR(), painelDate: todayBR(), today: todayBR(),
  fluxoStage: 'revisao_interna', fluxoQuery: '', fluxoClient: '',
  settings: {},
  render: () => {}
};
// permissões configuráveis pelo admin (Configurações); o admin sempre tem todas
export const PERM_DEFAULTS = { manager: ['admin', 'gestora'], reviewer: ['admin', 'gestora', 'social_media'], ads: ['admin', 'trafego'], reports: ['admin', 'gestora', 'social_media', 'trafego'] };
export const permRoles = (key) => (Array.isArray(state.settings?.perms?.[key]) ? state.settings.perms[key] : PERM_DEFAULTS[key]);
export const hasPerm = (key, u = state.me) => !!u && (u.role === 'admin' || permRoles(key).includes(u.role));
export const isManager = (u = state.me) => hasPerm('manager', u);
export const isReviewer = (u = state.me) => hasPerm('reviewer', u);
export const canReports = (u = state.me) => hasPerm('reports', u);
// recursos que o admin liga e desliga
export const FEATURE_DEFAULTS = { lembrete_jeremias: true, lembrete_min: 120, alerta_saldo: true, ranking: true, publicacao_auto: true, chat_midia: true, ia_jeremias: true };
export const feature = (k) => (state.settings?.features?.[k] ?? FEATURE_DEFAULTS[k]);
export const menuHidden = (tab, u = state.me) => !!u && u.role !== 'admin' && (state.settings?.menus?.[u.role] || []).includes(tab);
export const person = (id) => state.people.find((x) => x.id === id) || { name: '—', avatar: 'alce', role: 'pendente' };
// quem cuida da peça agora: na produção é quem faz; da revisão interna em diante é quem revisa
// (enquanto ninguém assumiu, é a equipe de revisão: social media, gestão e admin)
export const REVIEW_STAGES = ['revisao_interna', 'revisao_cliente', 'agendamento', 'concluido'];
export const ownerOf = (t) => !REVIEW_STAGES.includes(t.stage) ? person(t.assigned_to)
  : t.reviewer_id ? person(t.reviewer_id) : { id: null, name: 'Equipe de revisão', team: true, role: 'revisao' };
export const ownerFace = (t, size = 22) => { const o = ownerOf(t); return o.team ? `<span class="team-face" style="width:${size}px;height:${size}px;max-width:${size}px" title="Social media, gestão e admin">${I.check}</span>` : face(o, size); };
export const clientName = (id) => state.clients.find((c) => c.id === id)?.name || '';

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const firstName = (n = '') => n.trim().split(/\s+/)[0] || '';
export const initials = (n = '') => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
export const dObj = (iso) => new Date(iso + 'T12:00:00Z');
export const fmtShort = (iso) => { const d = dObj(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
export const fmtDay = (iso) => {
  const t = todayBR();
  if (iso === t) return 'Hoje';
  if (iso === addDays(t, -1)) return 'Ontem';
  if (iso === addDays(t, 1)) return 'Amanhã';
  return `${WD[dObj(iso).getUTCDay()]}, ${fmtShort(iso)}`;
};
export const weekStart = (iso) => addDays(iso, -((dObj(iso).getUTCDay() + 6) % 7));
export const localDate = (ts) => ts ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ts)) : null;
export const hhmm = (ts) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(ts));
export const ago = (ts) => {
  const m = Math.round((Date.now() - new Date(ts)) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} dia${d > 1 ? 's' : ''}`;
};
export const isLate = (t) => (t.status === 'finalizada' ? localDate(t.completed_at) > t.due_date : t.due_date < todayBR());
export const sortTasks = (a, b) => {
  const done = (x) => (x.status === 'finalizada' ? 1 : 0);
  return done(a) - done(b) || PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || a.due_date.localeCompare(b.due_date);
};
export const summary = (list) => {
  const c = { total: list.length, finalizada: 0, incompleta: 0, nao_realizada: 0, em_alteracao: 0, pendente: 0, late: 0 };
  list.forEach((t) => { c[t.status]++; if (isLate(t)) c.late++; });
  return c;
};
export const saudacao = () => {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date()));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
};

// foto de perfil (se houver) ou o bichinho escolhido
export const face = (u, size = 40) => u?.photo_url
  ? `<img class="avatar" src="${esc(u.photo_url)}" width="${size}" height="${size}" alt="${esc(u.name || '')}" loading="lazy">`
  : avatarSVG(u?.avatar, size);

export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2800);
}

export const hideTip = () => document.getElementById('tip')?.classList.remove('show');
window.addEventListener('scroll', hideTip, { passive: true });

// Formas de abrir: metade da tela (lado), janela no centro (fundo desfocado) ou tela cheia
const SHEET_MODES = [['side', 'Metade da tela', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16"/><rect x="12" y="4" width="9" height="16" fill="currentColor" stroke="none" opacity=".5"/></svg>'],
  ['center', 'Janela no centro', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16"/><rect x="7" y="8" width="10" height="8" fill="currentColor" stroke="none" opacity=".5"/></svg>'],
  ['full', 'Tela cheia', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16" fill="currentColor" fill-opacity=".5"/></svg>']];
const sheetMode = () => { try { return localStorage.getItem('elvt-sheet-mode2') || 'center'; } catch { return 'center'; } };
export let sheetOpen = false;
export function openSheet(html, bind, opts = {}) {
  hideTip();
  const root = $('#sheet-root');
  const mode = opts.modes ? sheetMode() : 'side';
  root.innerHTML = `<div class="overlay ${opts.modes ? 'm-' + mode : ''}" data-close></div><div class="sheet ${opts.modes ? 'm-' + mode : ''}" role="dialog" aria-modal="true">${html}</div>`;
  if (opts.modes) {
    const head = root.querySelector('.sheet-head');
    const sw = document.createElement('div');
    sw.className = 'sheet-modes';
    sw.innerHTML = SHEET_MODES.map(([k, l, ic]) => `<button type="button" data-mode="${k}" class="${k === mode ? 'on' : ''}" title="${l}" aria-label="${l}">${ic}</button>`).join('');
    head.insertBefore(sw, head.lastElementChild);
    sw.onclick = (e) => {
      const b = e.target.closest('[data-mode]'); if (!b) return;
      try { localStorage.setItem('elvt-sheet-mode2', b.dataset.mode); } catch { /* */ }
      ['.overlay', '.sheet'].forEach((sel) => { const el = root.querySelector(sel); el.className = el.className.replace(/\bm-\w+/g, '').trim() + ' m-' + b.dataset.mode; });
      sw.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    };
  }
  document.body.style.overflow = 'hidden';
  sheetOpen = true;
  let cleanup = null;
  const close = () => {
    if (!sheetOpen) return;
    sheetOpen = false;
    try { cleanup && cleanup(); } catch { /* */ }
    root.innerHTML = ''; document.body.style.overflow = ''; document.removeEventListener('keydown', onKey);
    window.dispatchEvent(new Event('elvt:sheet-closed'));
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelectorAll('[data-close]').forEach((el) => (el.onclick = close));
  if (bind) cleanup = bind(root, close) || null;
  if (typeof cleanup !== 'function') cleanup = null;
  return close;
}

// cor do cliente: a escolhida/automática da foto, ou uma cor fixa calculada pelo nome
const PALETTE = ['#cc0000', '#2b8fd6', '#e8913a', '#5fa047', '#9b5de5', '#d6249f', '#14a3a3', '#b5762f', '#e0b100', '#5a6cf0'];
export function clientColor(c) {
  if (!c) return null;
  if (c.color) return c.color;
  let h = 0; for (const ch of c.name || c.id || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// bolinha com a foto (ou as iniciais) do cliente
export function clientAvatar(c, size = 22) {
  if (!c) return '';
  const ini = (c.name || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return c.logo_url
    ? `<span class="cav" style="width:${size}px;height:${size}px;max-width:${size}px"><img src="${esc(c.logo_url)}" alt="" loading="lazy"></span>`
    : `<span class="cav" style="width:${size}px;height:${size}px;background:${clientColor(c)};font-size:${Math.max(8, Math.round(size * .4))}px">${esc(ini)}</span>`;
}

// texto com *negrito*, _itálico_ e ~riscado~ (o mesmo jeito do WhatsApp)
export function rich(text = '') {
  const e = esc(text);
  const wrap = (s, ch, tag) => s.replace(new RegExp(`(^|[\\s(>"'])\\${ch}(?=\\S)([^\\${ch}\\n]*?\\S)\\${ch}(?=$|[\\s.,!?;:)<"'])`, 'gm'), `$1<${tag}>$2</${tag}>`);
  return wrap(wrap(wrap(e, '*', 'b'), '_', 'i'), '~', 's');
}
// barra de formatação para um campo de texto (botões e atalhos Ctrl/Cmd + B, I e Shift+X)
export function fmtBar(ta, anchor = ta) {
  if (!ta || ta.dataset.fmt) return;
  ta.dataset.fmt = '1';
  anchor.insertAdjacentHTML('beforebegin', `<div class="fmt-bar" role="toolbar" aria-label="Formatação">
    <button type="button" data-f="*" title="Negrito (Ctrl+B)"><b>B</b></button><button type="button" data-f="_" title="Itálico (Ctrl+I)"><i>I</i></button><button type="button" data-f="~" title="Riscado (Ctrl+Shift+X)"><s>S</s></button></div>`);
  const bar = anchor.previousElementSibling;
  const apply = (m) => {
    const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
    let sel = v.slice(a, b);
    if (!sel) { ta.setRangeText(m + m, a, b, 'end'); ta.selectionStart = ta.selectionEnd = a + 1; }
    else {
      const lead = sel.match(/^\s*/)[0], trail = sel.match(/\s*$/)[0]; sel = sel.trim();
      const on = sel.startsWith(m) && sel.endsWith(m) && sel.length > 1;
      const out = lead + (on ? sel.slice(1, -1) : m + sel + m) + trail;
      ta.setRangeText(out, a, b, 'select');
    }
    ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  bar.addEventListener('mousedown', (e) => e.preventDefault());
  bar.onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) apply(b.dataset.f); };
  ta.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); apply('*'); } else if (k === 'i') { e.preventDefault(); apply('_'); } else if (k === 'x' && e.shiftKey) { e.preventDefault(); apply('~'); }
  });
}

// dica flutuante dos gráficos
export function tip(el, html) {
  let t = $('#tip');
  if (!t) { t = document.createElement('div'); t.id = 'tip'; t.className = 'tip'; document.body.appendChild(t); }
  const show = (x, y) => {
    t.innerHTML = html(); t.classList.add('show');
    const r = t.getBoundingClientRect();
    t.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px';
    t.style.top = Math.max(8, y - r.height - 14) + 'px';
  };
  el.addEventListener('pointerenter', (e) => show(e.clientX, e.clientY));
  el.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
  el.addEventListener('pointerleave', () => t.classList.remove('show'));
}

// números que sobem ao aparecer
export function countUp(root = document) {
  root.querySelectorAll('[data-count]').forEach((el) => {
    const to = Number(el.dataset.count); const dur = 700; const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// efeito de "onda" no toque em qualquer botão principal
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.btn, .nav .plus, .day, .chips button, .seg button, .status-opts button');
  if (!b || b.disabled) return;
  const r = b.getBoundingClientRect();
  const s = document.createElement('span');
  s.className = 'ripple'; s.style.left = e.clientX - r.left + 'px'; s.style.top = e.clientY - r.top + 'px';
  if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
  b.style.overflow = 'hidden';
  b.appendChild(s); setTimeout(() => s.remove(), 650);
});

export async function busy(btn, fn) {
  btn.disabled = true; btn.classList.add('loading');
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove('loading'); }
}

export const emptyBox = (msg) => `<div class="empty"><img src="assets/img/seta.svg" alt=""><p>${msg}</p></div>`;

// ---------- Tema claro / escuro ----------
export const theme = {
  get() { return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'; },
  set(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('elvt-theme', t); } catch { /* sem armazenamento */ }
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f3f3f3' : '#181818');
  },
  toggle() { this.set(this.get() === 'light' ? 'dark' : 'light'); }
};

// cor de cada menu (ícone colorido com forma de fundo)
export const MENU_COLORS = {
  visao: '#f08c2e', hoje: '#f08c2e', painel: '#f08c2e', agenda: '#2f9be0', ia: '#ff4d4d',
  fluxo: '#9b5de5', posts: '#e0508f', relatorios: '#3d7be0', satisfacao: '#e0b100',
  clientes: '#5a6cf0', onboarding: '#ff6b5a', redes: '#14a3a3',
  automacoes: '#f0b429', ranking: '#e0a020', chat: '#2fb37a', energia: '#8bc34a',
  saldos: '#22a06b', financeiro: '#0fa3a3', equipe: '#4a8fe0', config: '#8a8a9a', perfil: '#8a8a9a'
};
export const ico = (key, svg) => `<span class="ico" style="--ic:${MENU_COLORS[key] || 'var(--red-hi)'}">${svg}</span>`;

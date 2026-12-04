// Integração com UMA conta Google da agência (o admin conecta uma vez): Agenda com Google Meet para todos.
// O Google não deixa abrir o Meet dentro de outro site: a reunião abre numa aba nova, com o link criado pelo CRM.
import { api } from './api.js';
import { I, state, esc, toast } from './ui.js';

const GLOGO = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

export const google = {
  status: { connected: false },
  async load() {
    try { this.status = await api.googleStatus(); } catch { this.status = { connected: false }; }
    // volta do login do Google
    const qs = new URLSearchParams(location.search);
    const r = qs.get('google');
    if (r) {
      const msg = { ok: 'Conta Google conectada!', cancelado: 'Conexão com o Google cancelada.', erro: 'Não foi possível conectar o Google. Tente de novo.', sem_permissao: 'O Google não liberou o acesso. Tente de novo e marque todas as permissões.' }[r];
      if (msg) setTimeout(() => toast(msg), 600);
      qs.delete('google');
      history.replaceState(null, '', `${location.pathname}${qs.toString() ? '?' + qs : ''}${location.hash}`);
      if (r === 'ok') try { this.status = await api.googleStatus(); } catch { /* */ }
    }
  },
  connected() { return !!this.status?.connected; },
  async connect() {
    try {
      const back = `${location.origin}${location.pathname}${api.demo ? '?demo' : ''}`;
      const { url } = await api.google({ action: 'start', return_to: back });
      location.href = url;
    } catch (e) { toast(e.message); }
  },
  async disconnect() {
    if (!confirm('Desconectar o Google da agência? Ninguém conseguirá criar reuniões com Meet até conectar de novo.')) return;
    try { await api.google({ action: 'disconnect' }); this.status = { connected: false }; toast('Google da agência desconectado.'); state.render(); } catch (e) { toast(e.message); }
  },
  async createMeeting(ev) {
    const r = await api.google({ action: 'meet', event: { title: ev.title, description: ev.description, location: ev.location, starts_at: ev.starts_at, ends_at: ev.ends_at, all_day: ev.all_day, attendees: ev.attendees } });
    return r;
  },
  // eventos do Google Agenda da agência (com cache curto para não pedir a cada clique)
  _cache: new Map(),
  async events(fromIso, toIso) {
    if (!this.connected()) return [];
    const k = `${fromIso}|${toIso}`; const c = this._cache.get(k);
    if (c && Date.now() - c.t < 60000) return c.v;
    try {
      const r = await api.google({ action: 'list_events', from: fromIso, to: toIso });
      if (!Array.isArray(r?.events)) throw new Error(r?.connected === false ? 'a conta Google da agência não está salva no banco (rode o schema.sql e conecte de novo).' : 'a função google-auth no Supabase está na versão antiga (atualize e clique em Deploy).');
      const v = r.events; this.info = { ok: true, n: v.length, cals: r.calendars || [], hint: r.hint || '' }; this._cache.set(k, { t: Date.now(), v }); return v;
    } catch (e) { this.info = { ok: false, msg: e.message }; toast(`Google Agenda: ${e.message}`); return []; }
  },
  async driveFolder(clientId) { return api.google({ action: 'drive_folder', client_id: clientId }); },
  connectCard() {
    const on = this.connected();
    const adm = state.me?.role === 'admin';
    return `<section class="card ag-google rise"><h3>${GLOGO} Google Agenda e Meet da agência</h3>
      ${on ? `<p class="muted">Conectado em <b style="color:var(--white)">${esc(this.status.email || 'conta da agência')}</b>. Ao criar um compromisso, marque "Criar Google Meet": o link é gerado e todos os participantes recebem o convite.</p>
        ${this.info ? `<p class="g-info ${this.info.ok ? 'ok' : 'err'}">${this.info.ok ? `${this.info.n} compromisso${this.info.n === 1 ? '' : 's'} do Google neste período${this.info.cals?.length ? ` (agendas: ${esc(this.info.cals.join(', '))})` : ''}.${this.info.hint ? `<br><b>${esc(this.info.hint)}</b>` : ''}` : `Não foi possível ler a agenda: ${esc(this.info.msg)}`}</p>` : ''}
        ${adm && this.status.drive === false ? `<p class="g-info err">Para o Jeremias IA ler as pastas do Drive, reconecte a conta e aceite a permissão de leitura do Drive.</p><button class="btn btn-white btn-sm" data-g="on" style="width:100%;margin-top:10px">${GLOGO} Reconectar e liberar o Drive</button>` : ''}
        ${adm ? '<button class="btn btn-ghost btn-sm" data-g="off" style="width:100%;margin-top:10px">Desconectar</button>' : ''}`
      : adm ? `<p class="muted">Conecte a conta Google da agência uma vez. Todos da equipe passam a criar reuniões com Meet direto daqui.</p>
        <button class="btn btn-white btn-sm" data-g="on" style="width:100%;margin-top:10px">${GLOGO} Conectar Google da agência</button>`
      : '<p class="muted">O administrador ainda não conectou o Google da agência. Enquanto isso, cole o link da reunião no compromisso.</p>'}</section>`;
  },
  bindConnect(root) {
    root.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => (b.dataset.g === 'on' ? google.connect() : google.disconnect()); });
  },
  logo: GLOGO,
  icon: I.camera
};

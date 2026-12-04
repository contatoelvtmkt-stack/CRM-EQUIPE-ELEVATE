// Supabase Edge Function: google-auth
// Conecta UMA conta Google da agência (o administrador conecta uma vez) para todos: Agenda com Google Meet e Drive.
//   CRM:    POST { action: 'start', return_to }           → { url }   (abre o login do Google)
//   Google: GET  ?code=…&state=…                           → salva o acesso e volta para o CRM
//   CRM:    POST { action: 'meet', event }                 → { meet_url, event_id, html_link }
//   CRM:    POST { action: 'drive_folder', client_id }     → { url }   (cria/abre a pasta do cliente)
//   CRM:    POST { action: 'disconnect' }
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "google-auth"
// Em "Details", desligue "Enforce JWT verification" (o Google volta sem login do Supabase; a função confere sozinha).
// Secrets: GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (Google Cloud → APIs e serviços → Credenciais → ID do cliente OAuth).

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
// .trim() e sem aspas: um espaço ou aspas copiados junto geram o erro 401 invalid_client do Google
const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '');
const CID = clean(Deno.env.get('GOOGLE_CLIENT_ID'));
const CSECRET = clean(Deno.env.get('GOOGLE_CLIENT_SECRET'));
const REDIRECT = `${URL_}/functions/v1/google-auth`;
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.readonly'];
// só volta para endereços do próprio CRM
// endereços extras do CRM (ex.: domínio na Hostinger) no secret APP_ORIGINS, separados por vírgula
const ORIGINS = clean(Deno.env.get('APP_ORIGINS')).split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
const ALLOWED = [/^https:\/\/crm\.elvtmkt\.com\.br(\/|$)/, /^https:\/\/crm-equipe-elevate\.vercel\.app\//, /^https:\/\/[a-z0-9-]+\.github\.io\//, /^https:\/\/[a-z0-9-]+-[a-z0-9-]+\.vercel\.app\//, /^http:\/\/localhost(:\d+)?\//,
  ...ORIGINS.map((o) => new RegExp('^' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\/|$)'))];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Obj = Record<string, any>;

// ---------- banco ----------
const dbHeaders = (extra: Record<string, string> = {}) => ({
  apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}), 'Content-Type': 'application/json', ...extra
});
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: dbHeaders((init.headers as Record<string, string>) ?? {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Banco: ${t}`);
  return t ? JSON.parse(t) : null;
}
async function caller(req: Request): Promise<Obj | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || !jwt.startsWith('eyJ')) return null;
  const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!u.ok) return null;
  const { id } = await u.json();
  const [p] = await db(`profiles?id=eq.${id}&select=id,name,role,active,removed_at`);
  return p && p.active !== false && !p.removed_at && p.role !== 'pendente' ? p : null;
}

// ---------- estado assinado (protege o retorno do Google) ----------
const enc = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
async function hmac(data: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(CSECRET + KEY.slice(0, 16)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
async function signState(o: Obj) { const p = b64u(enc.encode(JSON.stringify(o))); return `${p}.${await hmac(p)}`; }
async function readState(s: string): Promise<Obj | null> {
  const [p, sig] = (s || '').split('.');
  if (!p || !sig || sig !== await hmac(p)) return null;
  const o = JSON.parse(fromB64u(p));
  return Date.now() - o.t > 15 * 60e3 ? null : o;
}

// ---------- Google ----------
async function accessToken() {
  const [row] = await db('google_agency?id=eq.1&select=refresh_token');
  if (!row) throw new Error('O Google da agência ainda não foi conectado. O administrador conecta em Agenda → Conectar Google.');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CID, client_secret: CSECRET, refresh_token: row.refresh_token, grant_type: 'refresh_token' })
  });
  const d = await r.json();
  if (!r.ok) {
    if (d.error === 'invalid_grant') { await db('google_agency?id=eq.1', { method: 'DELETE' }); throw new Error('O acesso ao Google expirou. O administrador precisa conectar de novo na Agenda.'); }
    throw new Error(d.error_description || d.error || 'Erro no Google');
  }
  return d.access_token as string;
}
async function g(token: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Erro ${r.status} no Google`);
  return d;
}

// ---------- Drive (somente leitura) ----------
const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,mimeType,modifiedTime,createdTime,size,webViewLink,parents,owners(displayName),lastModifyingUser(displayName)';
const TYPE: Record<string, string> = {
  [FOLDER]: 'pasta', 'application/vnd.google-apps.document': 'documento Google', 'application/vnd.google-apps.spreadsheet': 'planilha Google',
  'application/vnd.google-apps.presentation': 'apresentação Google', 'application/pdf': 'PDF', 'application/vnd.google-apps.shortcut': 'atalho'
};
const kind = (m: string) => TYPE[m] || (m.startsWith('image/') ? 'imagem' : m.startsWith('video/') ? 'vídeo' : m.startsWith('audio/') ? 'áudio' : /sheet|excel|csv/.test(m) ? 'planilha' : /word|document|text/.test(m) ? 'documento' : /presentation|powerpoint/.test(m) ? 'apresentação' : 'outro');
const slimF = (f: Obj) => ({ id: f.id, nome: f.name, tipo: kind(f.mimeType), modificado: f.modifiedTime, criado: f.createdTime, tamanho_mb: f.size ? Math.round(Number(f.size) / 1048576 * 10) / 10 : undefined, por: f.lastModifyingUser?.displayName, link: f.webViewLink });
const esc_ = (s: string) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function dlist(token: string, q: string, max = 200, order = 'folder,name') {
  const out: Obj[] = []; let pageToken = '';
  while (out.length < max) {
    const p = new URLSearchParams({ q, fields: `nextPageToken,files(${FIELDS})`, pageSize: String(Math.min(200, max - out.length)), orderBy: order, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives', ...(pageToken ? { pageToken } : {}) });
    const d = await g(token, `https://www.googleapis.com/drive/v3/files?${p}`);
    out.push(...(d.files ?? [])); pageToken = d.nextPageToken || ''; if (!pageToken) break;
  }
  return out;
}
async function folderId(token: string, b: Obj) {
  if (b.pasta_id) return String(b.pasta_id);
  if (!b.pasta_nome) return 'root';
  const f = await dlist(token, `mimeType='${FOLDER}' and trashed=false and name contains '${esc_(b.pasta_nome)}'`, 10, 'modifiedTime desc');
  if (!f.length) throw new Error(`Nenhuma pasta com o nome "${b.pasta_nome}" no Drive.`);
  return f[0].id;
}
async function drive(token: string, b: Obj): Promise<Obj> {
  const op = String(b.op || '');
  if (op === 'buscar') {
    const txt = String(b.texto || '').trim();
    const conds = ['trashed=false'];
    if (txt) conds.push(`(name contains '${esc_(txt)}' or fullText contains '${esc_(txt)}')`);
    if (b.somente_pastas) conds.push(`mimeType='${FOLDER}'`);
    if (b.desde) conds.push(`modifiedTime >= '${new Date(b.desde).toISOString()}'`);
    const files = await dlist(token, conds.join(' and '), 40, 'modifiedTime desc');
    return { total: files.length, arquivos: files.map(slimF) };
  }
  if (op === 'listar') {
    const id = await folderId(token, b);
    const files = await dlist(token, `'${esc_(id)}' in parents and trashed=false`, 300);
    return { pasta_id: id, total: files.length, itens: files.map(slimF) };
  }
  if (op === 'metricas') {
    // percorre a pasta e as subpastas (até 4 níveis / 3000 itens) e resume o que tem dentro
    const root = await folderId(token, b);
    const [meta] = root === 'root' ? [{ name: 'Meu Drive' }] : [await g(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(root)}?fields=name&supportsAllDrives=true`)];
    const porTipo: Record<string, number> = {}; const subpastas: Obj[] = []; const recentes: Obj[] = [];
    let total = 0, bytes = 0, visitados = 0;
    const walk = async (id: string, depth: number, path: string, sub: Obj | null) => {
      if (visitados > 3000) return;
      const items = await dlist(token, `'${esc_(id)}' in parents and trashed=false`, 1000);
      visitados += items.length;
      for (const f of items) {
        if (f.mimeType === FOLDER) {
          const s = sub ?? { nome: `${path}${f.name}`, id: f.id, arquivos: 0, tamanho_mb: 0, ultima_alteracao: '' };
          if (!sub) subpastas.push(s);
          if (depth < 4) await walk(f.id, depth + 1, `${path}${f.name}/`, s);
          continue;
        }
        total++; bytes += Number(f.size || 0); porTipo[kind(f.mimeType)] = (porTipo[kind(f.mimeType)] || 0) + 1;
        recentes.push({ ...slimF(f), pasta: path || '(raiz)' });
        if (sub) { sub.arquivos++; sub.tamanho_mb += Number(f.size || 0) / 1048576; if (f.modifiedTime > sub.ultima_alteracao) sub.ultima_alteracao = f.modifiedTime; }
      }
    };
    await walk(root, 1, '', null);
    recentes.sort((a, z) => String(z.modificado).localeCompare(String(a.modificado)));
    const semana = new Date(Date.now() - 7 * 864e5).toISOString(), mes = new Date(Date.now() - 30 * 864e5).toISOString();
    return {
      pasta: meta.name, pasta_id: root, arquivos: total, tamanho_total_mb: Math.round(bytes / 1048576), por_tipo: porTipo,
      alterados_7_dias: recentes.filter((r) => r.modificado >= semana).length, alterados_30_dias: recentes.filter((r) => r.modificado >= mes).length,
      subpastas: subpastas.map((s) => ({ ...s, tamanho_mb: Math.round(s.tamanho_mb) })), mais_recentes: recentes.slice(0, 25),
      incompleto: visitados > 3000 ? 'pasta muito grande: o resumo considera os primeiros 3000 itens' : undefined
    };
  }
  if (op === 'ler') {
    const id = String(b.arquivo_id || '');
    if (!id) throw new Error('Informe o arquivo.');
    const f = await g(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=${FIELDS}&supportsAllDrives=true`);
    const exp: Record<string, string> = { 'application/vnd.google-apps.document': 'text/plain', 'application/vnd.google-apps.spreadsheet': 'text/csv', 'application/vnd.google-apps.presentation': 'text/plain' };
    let url = '';
    if (exp[f.mimeType]) url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(exp[f.mimeType])}`;
    else if (/^text\/|json|csv|xml/.test(f.mimeType) && Number(f.size || 0) < 3e6) url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`;
    else return { arquivo: slimF(f), conteudo: null, aviso: `Não dá para ler o conteúdo de ${kind(f.mimeType)} por aqui; só os dados do arquivo.` };
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Não foi possível ler o arquivo (${r.status}).`);
    const t = await r.text();
    return { arquivo: slimF(f), conteudo: t.slice(0, 40000), cortado: t.length > 40000 || undefined, obs: f.mimeType.includes('spreadsheet') ? 'planilha Google: só a primeira aba vem no CSV' : undefined };
  }
  throw new Error('Operação do Drive desconhecida.');
}

async function callback(url: URL) {
  const st = await readState(url.searchParams.get('state') ?? '');
  const back = (q: string) => Response.redirect(`${st?.r || 'https://crm-equipe-elevate.vercel.app/'}${(st?.r || '').includes('?') ? '&' : '?'}${q}`, 302);
  if (!st) return new Response('Link de conexão inválido ou expirado. Volte ao CRM e tente de novo.', { status: 400 });
  if (url.searchParams.get('error')) return back('google=cancelado');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: url.searchParams.get('code') ?? '', client_id: CID, client_secret: CSECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' })
  });
  const d = await r.json();
  if (!r.ok) return back('google=erro');
  let email = '';
  try { email = JSON.parse(fromB64u(String(d.id_token).split('.')[1])).email ?? ''; } catch { /* sem e-mail */ }
  if (!d.refresh_token) {
    // já autorizado antes: mantém o token salvo
    const [old] = await db('google_agency?id=eq.1&select=id');
    if (!old) return back('google=sem_permissao');
    await db('google_agency?id=eq.1', { method: 'PATCH', body: JSON.stringify({ email, scope: d.scope ?? '' }) });
    return back('google=ok');
  }
  await db('google_agency', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id: 1, email, refresh_token: d.refresh_token, scope: d.scope ?? '', connected_by: st.u, connected_at: new Date().toISOString() }) });
  return back('google=ok');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!CID || !CSECRET) return json({ error: 'Falta configurar GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nos Secrets do Supabase.' }, 500);
    const url = new URL(req.url);
    if (req.method === 'GET') return await callback(url);

    const me = await caller(req);
    if (!me) return json({ error: 'Entre no CRM para conectar o Google.' }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.action === 'start') {
      if (me.role !== 'admin') return json({ error: 'Só o administrador conecta o Google da agência.' }, 403);
      const r = String(body.return_to || '');
      if (!ALLOWED.some((re) => re.test(r))) return json({ error: 'Endereço de retorno não permitido.' }, 400);
      const state = await signState({ u: me.id, r, t: Date.now() });
      const q = new URLSearchParams({ client_id: CID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }
    if (body.action === 'disconnect') {
      if (me.role !== 'admin') return json({ error: 'Só o administrador desconecta o Google da agência.' }, 403);
      const [row] = await db('google_agency?id=eq.1&select=refresh_token');
      if (row) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(row.refresh_token)}`, { method: 'POST' }).catch(() => {});
      await db('google_agency?id=eq.1', { method: 'DELETE' });
      return json({ ok: true });
    }
    if (body.action === 'list_events') {
      // eventos que já existem no Google Agenda da agência, para aparecer na Agenda do CRM
      const [conn] = await db('google_agency?id=eq.1&select=id');
      if (!conn) return json({ connected: false, events: [] });
      const token = await accessToken();
      const timeMin = new Date(body.from || Date.now() - 31 * 864e5).toISOString();
      const timeMax = new Date(body.to || Date.now() + 62 * 864e5).toISOString();
      // todas as agendas da conta (principal, secundárias e compartilhadas), menos feriados/aniversários
      let cals: Obj[] = [{ id: 'primary', summary: 'Principal' }];
      let hint = '';
      try {
        const cl = await g(token, 'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=50');
        const list = (cl.items ?? []).filter((c: Obj) => !/#holiday@|#contacts@|addressbook#/.test(c.id) && c.selected !== false);
        if (list.length) cals = list;
      } catch { hint = 'Reconecte o Google para o CRM ler também as outras agendas da conta.'; }
      const out: Obj[] = [];
      for (const cal of cals) {
        let pageToken = '';
        for (let i = 0; i < 5; i++) {
          const q = new URLSearchParams({ timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '250', ...(pageToken ? { pageToken } : {}) });
          let d: Obj;
          try { d = await g(token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`); } catch { break; }
          for (const e of d.items ?? []) {
            if (e.status === 'cancelled') continue;
            out.push({
              id: e.id, title: e.summary || '(sem título)', all_day: !!e.start?.date, calendar: cal.summaryOverride || cal.summary || '',
              starts_at: e.start?.dateTime || `${e.start?.date}T00:00:00-03:00`, ends_at: e.end?.dateTime || `${e.end?.date}T00:00:00-03:00`,
              location: e.location || '', description: String(e.description || '').slice(0, 2000),
              meet_url: e.hangoutLink || e.conferenceData?.entryPoints?.find((x: Obj) => x.entryPointType === 'video')?.uri || null,
              html_link: e.htmlLink, attendees: (e.attendees || []).map((a: Obj) => a.email).filter(Boolean).slice(0, 30)
            });
          }
          pageToken = d.nextPageToken || ''; if (!pageToken) break;
        }
      }
      return json({ connected: true, events: out, calendars: cals.map((c) => c.summaryOverride || c.summary || c.id), hint });
    }
    if (body.action === 'meet') {
      const ev = body.event ?? {};
      const token = await accessToken();
      const ids: string[] = Array.isArray(ev.attendees) ? ev.attendees : [];
      const people = ids.length ? await db(`profiles?id=in.(${ids.map(encodeURIComponent).join(',')})&select=email`) : [];
      const created = await g(token, 'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', {
        method: 'POST',
        body: JSON.stringify({
          summary: String(ev.title || 'Reunião').slice(0, 200),
          description: String(ev.description || '').slice(0, 4000),
          location: String(ev.location || ''),
          start: ev.all_day ? { date: String(ev.starts_at).slice(0, 10) } : { dateTime: ev.starts_at, timeZone: 'America/Sao_Paulo' },
          end: ev.all_day ? { date: String(ev.ends_at).slice(0, 10) } : { dateTime: ev.ends_at || ev.starts_at, timeZone: 'America/Sao_Paulo' },
          attendees: people.filter((p: Obj) => p.email).map((p: Obj) => ({ email: p.email })),
          conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } }
        })
      });
      return json({ meet_url: created.hangoutLink ?? null, event_id: created.id, html_link: created.htmlLink });
    }
    if (body.action === 'drive') {
      // leitura do Google Drive da agência para o Jeremias IA (só leitura; nada é alterado)
      const [st] = await db('app_settings?id=eq.1&select=data').catch(() => [{}]);
      const per = (k: string, d: string[]) => (Array.isArray(st?.data?.perms?.[k]) ? st.data.perms[k] : d);
      const ok = me.role === 'admin' || per('manager', ['admin', 'gestora']).includes(me.role) || per('reviewer', ['admin', 'gestora', 'social_media']).includes(me.role);
      if (!ok) return json({ error: 'Sua função não tem acesso ao Drive da agência.' }, 403);
      const [conn] = await db('google_agency?id=eq.1&select=scope');
      if (!conn) return json({ error: 'O Google da agência não está conectado (Agenda → Conectar Google).' }, 400);
      if (!/drive\.readonly|auth\/drive( |$)/.test(conn.scope || '')) return json({ error: 'O Google da agência foi conectado antes da permissão de leitura do Drive. O administrador precisa reconectar em Agenda → Desconectar → Conectar Google da agência.' }, 400);
      return json(await drive(await accessToken(), body));
    }
    if (body.action === 'drive_folder') {
      if (!['admin', 'gestora', 'social_media'].includes(me.role)) return json({ error: 'Sem permissão.' }, 403);
      const [c] = await db(`clients?id=eq.${encodeURIComponent(body.client_id)}&select=id,name,drive_folder_id,drive_folder_url`);
      if (!c) return json({ error: 'Cliente não encontrado.' }, 404);
      if (c.drive_folder_url) return json({ url: c.drive_folder_url, id: c.drive_folder_id });
      const token = await accessToken();
      const f = await g(token, 'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
        method: 'POST', body: JSON.stringify({ name: `Elevate · ${c.name}`, mimeType: 'application/vnd.google-apps.folder' })
      });
      await db(`clients?id=eq.${c.id}`, { method: 'PATCH', body: JSON.stringify({ drive_folder_id: f.id, drive_folder_url: f.webViewLink }) });
      return json({ url: f.webViewLink, id: f.id });
    }
    return json({ error: 'Ação desconhecida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

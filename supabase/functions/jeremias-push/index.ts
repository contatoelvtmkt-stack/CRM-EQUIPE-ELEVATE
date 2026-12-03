// Supabase Edge Function: jeremias-push
// O Jeremias cobra como estão as demandas de hora em hora (8h às 18h, segunda a sexta), por notificação no
// celular e no computador, mesmo com o CRM fechado. A resposta (Tudo certo! / Devagar hoje) vai para a Energia do time.
//   CRM:  POST { action: 'public_key' }                       → { key }  (para o aparelho ativar as notificações)
//   CRM:  POST { action: 'test' }                             → envia uma cobrança de teste para quem pediu
//   SW:   POST { action: 'answer', u, slot, sig, answer }     → registra a resposta tocada na notificação
//   cron: POST { tick: true }                                 → envia a cobrança da hora para todo mundo
//   cron: POST { meetings: true }                             → avisa as reuniões 15 min antes e manda o resumo do dia às 8h
//   banco: POST { tasks: true }                               → envia os avisos de tarefa que mudou de etapa
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "jeremias-push"
// Em "Details", desligue "Enforce JWT verification" (o cron e a notificação chamam sem login; a função confere sozinha).
// Não precisa de secrets novos: as chaves do push são criadas sozinhas e ficam no banco.
// Para avisar também as reuniões do Google Agenda, usa os mesmos GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET da função google-auth.
import webpush from 'npm:web-push@3.6.7';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
const CONTACT = 'mailto:contato@elvtmkt.com.br';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Obj = Record<string, any>;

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

// chaves do push: criadas uma vez e guardadas no banco
let KEYS: Obj | null = null;
async function keys() {
  if (KEYS) return KEYS;
  let [k] = await db('push_keys?id=eq.1&select=*');
  if (!k) {
    const v = webpush.generateVAPIDKeys();
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    await db('push_keys?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ id: 1, vapid_public: v.publicKey, vapid_private: v.privateKey, secret }) });
    [k] = await db('push_keys?id=eq.1&select=*');
  }
  webpush.setVapidDetails(CONTACT, k.vapid_public, k.vapid_private);
  return (KEYS = k);
}
async function sign(data: string) {
  const k = await keys();
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(k.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const s = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return btoa(String.fromCharCode(...s)).replace(/[+/=]/g, '').slice(0, 32);
}

// horário de Brasília
const br = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: p.weekday as string };
};

// mensagens descontraídas (uma diferente a cada hora)
const MSGS: ((n: string) => string)[] = [
  (n) => `E aí, ${n}! Como estão as demandas por aí? ☕`,
  (n) => `Toc, toc! Jeremias passando pra saber: tudo nos trilhos, ${n}?`,
  (n) => `${n}, checagem relâmpago ⚡ Como está o andamento?`,
  (n) => `Ei, ${n}! As demandas estão voando ou de boa? ✈️`,
  (n) => `Pausa rápida, ${n}: como vai a lista de hoje?`,
  (n) => `Jeremias na área! 👋 Tudo certo com as entregas, ${n}?`,
  (n) => `${n}, me conta: o dia está rendendo? 🚀`,
  (n) => `Hora do check-in! Como estão as coisas, ${n}?`,
  (n) => `Passando só pra dar um alô, ${n}. Demandas em dia? 😄`,
  (n) => `${n}, bora ver: tá fluindo ou tá travando? 🧩`,
  (n) => `Opa, ${n}! Como está a energia por aí? 🔋`
];
const FIRST: Record<number, string> = {
  8: 'Bom dia! ☀️ Bora começar o dia com tudo?',
  12: 'Já já é hora do almoço 🍽️ Como estão as demandas até aqui?',
  18: 'Reta final do dia! 🏁 Ficou tudo certo hoje?'
};

// envia uma notificação qualquer para uma lista de pessoas (todos os aparelhos delas)
async function pushPeople(userIds: string[], payload: Obj) {
  await keys();
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  const subs: Obj[] = await db(`push_subscriptions?user_id=in.(${ids.join(',')})&select=*`);
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 20 * 60, urgency: 'high' });
      sent++;
    } catch (e) {
      const code = (e as Obj).statusCode;
      if (code === 404 || code === 410) await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' });
    }
  }));
  return sent;
}

// ---------- tarefas que mudaram de etapa ----------
async function taskNotices() {
  const since = new Date(Date.now() - 30 * 60e3).toISOString();
  // "pega" os avisos pendentes (se duas chamadas chegarem juntas, cada aviso sai uma vez só)
  const rows: Obj[] = await db(`task_notifications?pushed_at=is.null&created_at=gte.${since}&select=id`);
  if (!rows.length) return { sent: 0 };
  const claimed: Obj[] = await db(`task_notifications?pushed_at=is.null&id=in.(${rows.map((r) => r.id).join(',')})`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ pushed_at: new Date().toISOString() })
  });
  let sent = 0;
  for (const n of claimed) {
    sent += await pushPeople([n.user_id], { kind: 'tarefa', title: n.title, body: n.body, task: n.task_id, stage: n.stage, tag: n.root_id ? `tarefa-${n.root_id}` : `aviso-${n.id}` });
  }
  return { sent, avisos: claimed.length };
}

// ---------- reuniões ----------
const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '');
const hm = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
async function googleEvents(from: string, to: string): Promise<Obj[]> {
  const cid = clean(Deno.env.get('GOOGLE_CLIENT_ID')), cs = clean(Deno.env.get('GOOGLE_CLIENT_SECRET'));
  if (!cid || !cs) return [];
  const [row] = await db('google_agency?id=eq.1&select=refresh_token').catch(() => []);
  if (!row) return [];
  const t = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: cid, client_secret: cs, refresh_token: row.refresh_token, grant_type: 'refresh_token' }) }).then((r) => r.json()).catch(() => ({}));
  if (!t.access_token) return [];
  const g = (u: string) => fetch(u, { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json());
  let cals: Obj[] = [{ id: 'primary' }];
  try { const cl = await g('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=50'); const l = (cl.items ?? []).filter((c: Obj) => !/#holiday@|#contacts@|addressbook#/.test(c.id) && c.selected !== false); if (l.length) cals = l; } catch { /* só a principal */ }
  const out: Obj[] = [];
  for (const c of cals) {
    const q = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: 'true', orderBy: 'startTime', maxResults: '100' });
    const d = await g(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${q}`).catch(() => ({}));
    for (const e of d.items ?? []) {
      if (e.status === 'cancelled' || !e.start?.dateTime) continue;
      out.push({ id: `g:${e.id}`, title: e.summary || 'Reunião', starts_at: e.start.dateTime, all_day: false,
        meet_url: e.hangoutLink || e.conferenceData?.entryPoints?.find((x: Obj) => x.entryPointType === 'video')?.uri || null,
        emails: (e.attendees || []).map((a: Obj) => String(a.email || '').toLowerCase()).concat(String(e.organizer?.email || '').toLowerCase()) });
    }
  }
  return out;
}
async function meetings() {
  const now = Date.now();
  const people: Obj[] = await db('profiles?select=id,name,email&active=eq.true&removed_at=is.null&role=neq.pendente');
  const all = people.map((p) => p.id);
  const byEmail = new Map(people.filter((p) => p.email).map((p) => [String(p.email).toLowerCase(), p.id]));
  const crmTo = (e: Obj) => { const a = [...(e.attendees || [])]; if (e.created_by) a.push(e.created_by); return (e.attendees || []).length ? a : all; };
  const gTo = (e: Obj) => { const ids = e.emails.map((m: string) => byEmail.get(m)).filter(Boolean); return ids; };
  const already = async (key: string) => (await db(`event_notifications?key=eq.${encodeURIComponent(key)}&select=key`)).length > 0;
  const mark = (key: string) => db('event_notifications?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ key }) });
  let sent = 0;

  // 1) 15 minutos antes (pega também o que foi marcado em cima da hora)
  const from = new Date(now).toISOString(), to = new Date(now + 16 * 60e3).toISOString();
  const crm: Obj[] = await db(`events?select=id,title,kind,starts_at,all_day,meet_url,location,attendees,created_by&all_day=is.false&starts_at=gt.${from}&starts_at=lte.${to}`);
  const soon: Obj[] = [...crm.map((e) => ({ ...e, key: `crm:${e.id}:15`, to: crmTo(e) })), ...(await googleEvents(from, to)).map((e) => ({ ...e, key: `${e.id}:15`, to: gTo(e) }))];
  const seenTitles = new Set<string>();
  for (const e of soon) {
    const dup = `${e.title}|${e.starts_at}`; // a mesma reunião no CRM e no Google: avisa uma vez
    if (seenTitles.has(dup) || await already(e.key)) continue;
    seenTitles.add(dup);
    const mins = Math.max(1, Math.round((new Date(e.starts_at).getTime() - now) / 60e3));
    sent += await pushPeople(e.to, { kind: 'reuniao', title: `📅 ${e.title}`, body: `Começa em ${mins} min · ${hm(e.starts_at)}${e.location ? ' · ' + e.location : ''}${e.meet_url ? ' · toque para entrar' : ''}`, url: e.meet_url || null, tag: e.key });
    await mark(e.key);
  }

  // 2) resumo do dia às 8h (horário de Brasília)
  const t = br();
  if (t.hour === 8) {
    const dayFrom = new Date(`${t.date}T00:00:00-03:00`).toISOString(), dayTo = new Date(`${t.date}T23:59:59-03:00`).toISOString();
    const dayCrm: Obj[] = await db(`events?select=id,title,starts_at,all_day,attendees,created_by&starts_at=gte.${dayFrom}&starts_at=lte.${dayTo}&order=starts_at`);
    const dayG = await googleEvents(dayFrom, dayTo);
    const perPerson = new Map<string, string[]>();
    const add = (ids: string[], line: string) => ids.forEach((id) => perPerson.set(id, [...(perPerson.get(id) || []), line]));
    const seen = new Set<string>();
    for (const e of dayCrm) { seen.add(`${e.title}|${e.starts_at}`); add(crmTo(e), `${e.all_day ? 'Dia todo' : hm(e.starts_at)} ${e.title}`); }
    for (const e of dayG) if (!seen.has(`${e.title}|${e.starts_at}`)) add(gTo(e), `${hm(e.starts_at)} ${e.title}`);
    for (const [id, lines] of perPerson) {
      const key = `resumo:${t.date}:${id}`;
      if (await already(key)) continue;
      const first = String(people.find((p) => p.id === id)?.name || '').split(' ')[0];
      sent += await pushPeople([id], { kind: 'reuniao', title: `☀️ Bom dia${first ? ', ' + first : ''}! Sua agenda de hoje`, body: lines.slice(0, 6).join(' · ') + (lines.length > 6 ? ` · +${lines.length - 6}` : ''), url: null, tag: key });
      await mark(key);
    }
  }
  return { sent };
}

async function sendTo(people: Obj[], slot: string, hour: number) {
  await keys();
  const ids = people.map((p) => p.id);
  if (!ids.length) return { sent: 0, removed: 0 };
  const subs: Obj[] = await db(`push_subscriptions?user_id=in.(${ids.join(',')})&select=*`);
  let sent = 0, removed = 0;
  await Promise.all(subs.map(async (s) => {
    const p = people.find((x) => x.id === s.user_id);
    const first = String(p?.name || '').split(' ')[0] || 'pessoal';
    const body = FIRST[hour] ? `${first}, ${FIRST[hour].charAt(0).toLowerCase()}${FIRST[hour].slice(1)}` : MSGS[(hour + first.length) % MSGS.length](first);
    const payload = JSON.stringify({ kind: 'jeremias', title: 'Jeremias 🤖', body, slot, u: s.user_id, sig: await sign(`${s.user_id}|${slot}`) });
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 50 * 60, urgency: 'high', topic: 'jeremias' });
      sent++;
    } catch (e) {
      const code = (e as Obj).statusCode;
      if (code === 404 || code === 410) { await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' }); removed++; }
      else console.error('push', code, (e as Error).message);
    }
  }));
  return { sent, removed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.tick) {
      const t = br();
      if (['Sat', 'Sun'].includes(t.weekday) || t.hour < 8 || t.hour > 18) return json({ ok: true, skipped: 'fora do horário' });
      const [st] = await db('app_settings?select=data&id=eq.1').catch(() => [{}]);
      if (st?.data?.features?.lembrete_jeremias === false) return json({ ok: true, skipped: 'lembrete desligado nas Configurações' });
      const people = await db('profiles?select=id,name&active=eq.true&removed_at=is.null&role=neq.pendente');
      return json({ ok: true, slot: `${t.date}T${t.hour}`, ...(await sendTo(people, `${t.date}T${t.hour}`, t.hour)) });
    }
    if (body.meetings) return json({ ok: true, ...(await meetings()) });
    if (body.tasks) return json({ ok: true, ...(await taskNotices()) });
    if (body.action === 'public_key') return json({ key: (await keys()).vapid_public });
    if (body.action === 'answer') {
      if (!['ok', 'devagar'].includes(body.answer) || !body.u || !body.slot) return json({ error: 'Resposta inválida.' }, 400);
      if (body.sig !== await sign(`${body.u}|${body.slot}`)) return json({ error: 'Link inválido.' }, 403);
      const since = new Date(Date.now() - 50 * 60e3).toISOString();
      const dup = await db(`pulses?user_id=eq.${body.u}&created_at=gte.${since}&select=id`);
      if (!dup.length) await db('pulses', { method: 'POST', body: JSON.stringify({ user_id: body.u, answer: body.answer }) });
      return json({ ok: true });
    }
    if (body.action === 'test') {
      const me = await caller(req);
      if (!me) return json({ error: 'Entre no CRM para continuar.' }, 401);
      const t = br();
      return json({ ok: true, ...(await sendTo([me], `${t.date}T${t.hour}-teste${Date.now()}`, t.hour)) });
    }
    return json({ error: 'Ação desconhecida.' }, 400);
  } catch (e) {
    console.error('jeremias-push', e);
    return json({ error: (e as Error).message }, 500);
  }
});

// Supabase Edge Function: jeremias-push
// O Jeremias cobra como estão as demandas de hora em hora (8h às 18h, segunda a sexta), por notificação no
// celular e no computador, mesmo com o CRM fechado. A resposta (Tudo certo! / Devagar hoje) vai para a Energia do time.
//   CRM:  POST { action: 'public_key' }                       → { key }  (para o aparelho ativar as notificações)
//   CRM:  POST { action: 'test' }                             → envia uma cobrança de teste para quem pediu
//   SW:   POST { action: 'answer', u, slot, sig, answer }     → registra a resposta tocada na notificação
//   cron: POST { tick: true }                                 → envia a cobrança da hora para todo mundo
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "jeremias-push"
// Em "Details", desligue "Enforce JWT verification" (o cron e a notificação chamam sem login; a função confere sozinha).
// Não precisa de secrets: as chaves do push são criadas sozinhas e ficam guardadas no banco.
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

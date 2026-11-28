// Supabase Edge Function: ig-webhook
// Recebe comentários e mensagens do Instagram (webhook da Meta) e roda as automações do CRM:
// palavra-chave no comentário ou no Direct → mensagem no Direct → perguntas, botões, "seguir para receber",
// condições, ações, espera, webhook e passar para humano.
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "ig-webhook"
// Em "Details", desligue "Enforce JWT verification" (a Meta chama sem login; a função confere a assinatura).
// Secrets: META_TOKEN (já existe), META_APP_SECRET (Chave secreta do app, em developers.facebook.com → app → Configurações → Básico)
//          e IG_VERIFY_TOKEN (uma senha qualquer que você inventa e repete na Meta ao cadastrar o webhook).
//   GET  ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…  → confirma o webhook
//   POST (Meta)                                                     → processa comentários e mensagens
//   POST { tick: true } (cron a cada minuto)                        → continua conversas que estavam no "Esperar"
//   POST { action: 'subscribe', client_id } (CRM)                   → liga o recebimento de eventos da página do cliente

const GRAPH = 'https://graph.facebook.com/v23.0';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
const META = Deno.env.get('META_TOKEN') ?? '';
const APP_SECRET = Deno.env.get('META_APP_SECRET') ?? '';
const VERIFY = Deno.env.get('IG_VERIFY_TOKEN') ?? '';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Obj = Record<string, any>;

// ---------- banco ----------
const dbHeaders = (extra: Record<string, string> = {}) => ({ apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}), 'Content-Type': 'application/json', ...extra });
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: dbHeaders((init.headers as Record<string, string>) ?? {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Banco: ${t}`);
  return t ? JSON.parse(t) : null;
}
const insert = (t: string, row: Obj) => db(t, { method: 'POST', body: JSON.stringify(row), headers: { Prefer: 'return=representation' } }).then((r) => r[0]);
const patch = (t: string, q: string, row: Obj) => db(`${t}?${q}`, { method: 'PATCH', body: JSON.stringify(row) });
const event = (a: Obj, run: Obj | null, kind: string, detail = '') => insert('automation_events', { automation_id: a.id, run_id: run?.id ?? null, kind, detail: detail.slice(0, 500) }).catch(() => {});

// ---------- Meta ----------
const pageTokens = new Map<string, string>();
async function pageToken(pageId: string) {
  if (pageTokens.has(pageId)) return pageTokens.get(pageId)!;
  const r = await fetch(`${GRAPH}/${pageId}?fields=access_token&access_token=${encodeURIComponent(META)}`);
  const d = await r.json();
  if (!d.access_token) throw new Error(d.error?.message || 'Sem acesso à página do cliente (confira se a página está atribuída ao usuário do sistema).');
  pageTokens.set(pageId, d.access_token);
  return d.access_token as string;
}
async function graph(token: string, path: string, body?: Obj, method = body ? 'POST' : 'GET') {
  const r = await fetch(`${GRAPH}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json().catch(() => ({}));
  if (d.error) throw new Error(d.error.error_user_msg || d.error.message);
  return d;
}
async function sendDM(ctx: Ctx, text: string, buttons: Obj[] = []) {
  const recipient = ctx.viaComment && !ctx.run.first_dm_at ? { comment_id: ctx.run.comment_id } : { id: ctx.run.igsid };
  const message: Obj = { text: text.slice(0, 1000) };
  if (buttons.length) message.quick_replies = buttons.slice(0, 13).map((b, i) => ({ content_type: 'text', title: String(b.title).slice(0, 20), payload: `b:${i}` }));
  await graph(ctx.token, '/me/messages', { recipient, message });
  if (!ctx.run.first_dm_at) { ctx.run.first_dm_at = new Date().toISOString(); await patch('automation_runs', `id=eq.${ctx.run.id}`, { first_dm_at: ctx.run.first_dm_at }); }
  await event(ctx.a, ctx.run, 'dm', text.slice(0, 120));
}
async function follows(ctx: Ctx) {
  try { const d = await graph(ctx.token, `/${ctx.run.igsid}?fields=is_user_follow_business,username`); if (d.username && !ctx.run.username) ctx.run.username = d.username; return !!d.is_user_follow_business; } catch { return false; }
}

// ---------- assinatura da Meta ----------
async function validSignature(req: Request, raw: string) {
  if (!APP_SECRET) return false;
  const sig = (req.headers.get('x-hub-signature-256') ?? '').replace(/^sha256=/, '');
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.length === sig.length && hex === sig;
}

// ---------- motor do fluxo ----------
type Ctx = { a: Obj; run: Obj; token: string; viaComment: boolean; client: Obj };
const nodesOf = (a: Obj): Obj[] => a.flow?.nodes ?? [];
const nodeById = (a: Obj, id?: string | null) => nodesOf(a).find((n) => n.id === id);
const nextOf = (a: Obj, n: Obj) => n.next ?? nodesOf(a)[nodesOf(a).indexOf(n) + 1]?.id ?? null;
const fill = (t: string, run: Obj) => String(t || '').replace(/\{nome\}/gi, run.data?.nome || '').replace(/@voce|\{usuario\}/gi, run.username ? '@' + run.username : '');
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;

async function save(ctx: Ctx, extra: Obj = {}) {
  Object.assign(ctx.run, extra, { updated_at: new Date().toISOString() });
  await patch('automation_runs', `id=eq.${ctx.run.id}`, { status: ctx.run.status, node_id: ctx.run.node_id, data: ctx.run.data, tags: ctx.run.tags, is_lead: ctx.run.is_lead, wait_until: ctx.run.wait_until ?? null, username: ctx.run.username ?? null, updated_at: ctx.run.updated_at });
}

// roda a partir de um nó até precisar esperar a pessoa (ou terminar)
async function runFrom(ctx: Ctx, id: string | null) {
  let guard = 0;
  let pendingText: string[] = [];
  const flush = async (buttons: Obj[] = []) => { if (pendingText.length) { await sendDM(ctx, pendingText.join('\n\n'), buttons); pendingText = []; } };
  while (id && guard++ < 30) {
    const n = nodeById(ctx.a, id);
    if (!n) break;
    ctx.run.node_id = n.id;
    switch (n.type) {
      case 'mensagem': {
        pendingText.push(fill(n.text, ctx.run));
        if (n.buttons?.length) { await flush(n.buttons); ctx.run.status = 'aguardando'; return save(ctx); }
        // o 1º envio após um comentário é a "resposta privada": junta as mensagens seguidas numa só
        id = nextOf(ctx.a, n); continue;
      }
      case 'pergunta': pendingText.push(fill(n.text, ctx.run)); await flush(); ctx.run.status = 'aguardando'; return save(ctx);
      case 'seguir': {
        if (await follows(ctx)) { id = n.yes ?? nextOf(ctx.a, n); continue; }
        pendingText.push(fill(n.text || 'Para receber, é só seguir o perfil e tocar no botão abaixo 😉', ctx.run));
        await flush([{ title: n.button || 'Já segui' }]);
        ctx.run.status = 'aguardando'; ctx.run.data._tries = 0; return save(ctx);
      }
      case 'condicao': {
        let ok = false;
        if (n.field === 'segue') ok = await follows(ctx);
        else if (n.field === 'tag') ok = (ctx.run.tags || []).includes(n.value);
        else if (n.field === 'resposta') ok = norm(String(ctx.run.data._last || '')).includes(norm(String(n.value || '')));
        else if (n.field === 'lead') ok = !!ctx.run.is_lead;
        id = ok ? n.yes : n.no; continue;
      }
      case 'acao': {
        if (n.kind === 'tag' && n.value && !ctx.run.tags.includes(n.value)) ctx.run.tags = [...ctx.run.tags, n.value];
        if (n.kind === 'lead' && !ctx.run.is_lead) { ctx.run.is_lead = true; await event(ctx.a, ctx.run, 'lead', 'marcado pelo fluxo'); }
        id = nextOf(ctx.a, n); continue;
      }
      case 'esperar': {
        await flush();
        const min = Math.max(1, Math.min(Number(n.minutes) || 60, 23 * 60)); // dentro da janela de 24h do Instagram
        ctx.run.status = 'aguardando'; ctx.run.wait_until = new Date(Date.now() + min * 60e3).toISOString();
        ctx.run.node_id = nextOf(ctx.a, n);
        return save(ctx);
      }
      case 'webhook': {
        try {
          if (/^https:\/\//.test(n.url || '')) await fetch(n.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ automacao: ctx.a.name, cliente: ctx.client.name, usuario: ctx.run.username, igsid: ctx.run.igsid, dados: ctx.run.data, tags: ctx.run.tags, lead: ctx.run.is_lead }) });
        } catch (e) { await event(ctx.a, ctx.run, 'erro', `Webhook: ${(e as Error).message}`); }
        id = nextOf(ctx.a, n); continue;
      }
      case 'humano': {
        if (n.text) pendingText.push(fill(n.text, ctx.run));
        await flush(); ctx.run.status = 'humano'; await event(ctx.a, ctx.run, 'humano', ctx.run.username ? '@' + ctx.run.username : ''); return save(ctx);
      }
      case 'fim': default:
        await flush(); ctx.run.status = 'concluido'; return save(ctx);
    }
  }
  await flush();
  ctx.run.status = 'concluido';
  return save(ctx);
}

// a pessoa respondeu no Direct durante uma conversa
async function onReply(ctx: Ctx, text: string, payload?: string) {
  const n = nodeById(ctx.a, ctx.run.node_id);
  ctx.run.data._last = text; ctx.run.last_user_at = new Date().toISOString();
  await patch('automation_runs', `id=eq.${ctx.run.id}`, { last_user_at: ctx.run.last_user_at });
  if (!n) return runFrom(ctx, null);
  if (n.type === 'mensagem' && n.buttons?.length) {
    let i = payload?.startsWith('b:') ? Number(payload.slice(2)) : n.buttons.findIndex((b: Obj) => norm(b.title) === norm(text));
    if (i < 0) i = -1;
    const b = n.buttons[i];
    await event(ctx.a, ctx.run, 'botao', b ? b.title : text);
    if (!b) { await sendDM(ctx, 'Toque em uma das opções abaixo 👇', n.buttons); return; }
    return runFrom(ctx, b.next ?? nextOf(ctx.a, n));
  }
  if (n.type === 'pergunta') {
    const kind = n.save_as || 'texto';
    let val: string | null = text.trim();
    if (kind === 'email') val = (text.match(EMAIL) || [null])[0];
    if (kind === 'telefone') { const dig = text.replace(/\D/g, ''); val = dig.length >= 10 && dig.length <= 13 ? dig : null; }
    if (!val) { await sendDM(ctx, kind === 'email' ? 'Hmm, não reconheci esse e-mail. Pode mandar de novo?' : 'Pode mandar seu WhatsApp com DDD? Ex.: 11 98888-7777'); return; }
    ctx.run.data[kind] = val;
    await event(ctx.a, ctx.run, 'resposta', `${kind}: ${val}`.slice(0, 120));
    if ((kind === 'email' || kind === 'telefone') && !ctx.run.is_lead) { ctx.run.is_lead = true; await event(ctx.a, ctx.run, 'lead', kind); }
    return runFrom(ctx, nextOf(ctx.a, n));
  }
  if (n.type === 'seguir') {
    if (await follows(ctx)) return runFrom(ctx, n.yes ?? nextOf(ctx.a, n));
    ctx.run.data._tries = (ctx.run.data._tries || 0) + 1;
    if (ctx.run.data._tries >= 2) return runFrom(ctx, n.no ?? nextOf(ctx.a, n));
    await sendDM(ctx, 'Ainda não apareceu que você segue 🤔 Segue o perfil e toque de novo:', [{ title: n.button || 'Já segui' }]);
    return save(ctx);
  }
  // em espera ou com humano: só registra
  await event(ctx.a, ctx.run, 'resposta', text.slice(0, 120));
}

function matches(a: Obj, text: string, source: 'comentario' | 'direct', mediaId?: string) {
  const t = a.trigger || {};
  if (t.source && t.source !== 'ambos' && t.source !== source) return false;
  // automação criada junto com um post que ainda não foi publicado: não responde em outros posts
  if (source === 'comentario' && t.task_root && !(Array.isArray(t.posts) && t.posts.length)) return false;
  if (source === 'comentario' && Array.isArray(t.posts) && t.posts.length && mediaId && !t.posts.includes(mediaId)) return false;
  const kws: string[] = (t.keywords || []).map((k: string) => norm(k)).filter(Boolean);
  if (!kws.length) return source === 'comentario';
  const tx = norm(text);
  return kws.some((k) => (t.match === 'exata' ? tx === k : tx.includes(k)));
}

async function start(a: Obj, client: Obj, token: string, igsid: string, username: string | undefined, source: 'comentario' | 'direct', commentId?: string, mediaId?: string) {
  const run = await insert('automation_runs', { automation_id: a.id, client_id: client.id, igsid, username: username ?? null, source, comment_id: commentId ?? null, media_id: mediaId ?? null, status: 'ativo', data: {}, tags: [] });
  await event(a, run, 'gatilho', source);
  const ctx: Ctx = { a, run, token, viaComment: source === 'comentario', client };
  try {
    const replies: string[] = (a.trigger?.public_replies || []).filter(Boolean);
    if (source === 'comentario' && commentId && replies.length) await graph(token, `/${commentId}/replies`, { message: fill(replies[Math.floor(Math.random() * replies.length)], run) }).catch((e) => event(a, run, 'erro', `Resposta no comentário: ${e.message}`));
    await runFrom(ctx, nodesOf(a)[0]?.id ?? null);
  } catch (e) {
    await event(a, run, 'erro', (e as Error).message);
    await patch('automation_runs', `id=eq.${run.id}`, { status: 'erro' });
  }
}

async function handleEntry(entry: Obj) {
  const igId = String(entry.id);
  const [client] = await db(`clients?ig_user_id=eq.${encodeURIComponent(igId)}&select=id,name,fb_page_id,ig_user_id`);
  if (!client?.fb_page_id) return;
  const autos: Obj[] = await db(`automations?client_id=eq.${client.id}&active=eq.true&select=*`);
  if (!autos.length) return;
  const token = await pageToken(client.fb_page_id);

  for (const ch of entry.changes ?? []) {
    if (ch.field !== 'comments') continue;
    const v = ch.value ?? {};
    const from = v.from ?? {};
    if (!from.id || from.id === igId) continue; // ignora comentários do próprio perfil
    for (const a of autos) {
      const dup = await db(`automation_runs?automation_id=eq.${a.id}&comment_id=eq.${encodeURIComponent(v.id)}&select=id`);
      if (dup.length) continue; // a Meta às vezes reenvia o mesmo comentário
      await event(a, null, 'interacao', 'comentario');
      if (!matches(a, v.text || '', 'comentario', v.media?.id)) continue;
      await start(a, client, token, from.id, from.username, 'comentario', v.id, v.media?.id);
      break;
    }
  }
  for (const m of entry.messaging ?? []) {
    const msg = m.message ?? {};
    if (msg.is_echo || !m.sender?.id || m.sender.id === igId) continue;
    const text = msg.text ?? m.postback?.title ?? '';
    const payload = msg.quick_reply?.payload ?? m.postback?.payload;
    const [run] = await db(`automation_runs?client_id=eq.${client.id}&igsid=eq.${encodeURIComponent(m.sender.id)}&status=in.(ativo,aguardando,humano)&order=updated_at.desc&limit=1&select=*`);
    if (run) {
      const a = autos.find((x) => x.id === run.automation_id) ?? (await db(`automations?id=eq.${run.automation_id}&select=*`))[0];
      if (a && run.status !== 'humano') { try { await onReply({ a, run, token, viaComment: false, client }, text, payload); } catch (e) { await event(a, run, 'erro', (e as Error).message); } }
      else if (a) await event(a, run, 'resposta', text.slice(0, 120));
      continue;
    }
    for (const a of autos) {
      if (!matches(a, text, 'direct')) continue;
      await event(a, null, 'interacao', 'direct');
      await start(a, client, token, m.sender.id, undefined, 'direct');
      break;
    }
  }
}

// conversas que estavam no "Esperar"
async function tick() {
  const due: Obj[] = await db(`automation_runs?status=eq.aguardando&wait_until=lte.${new Date().toISOString()}&select=*&limit=50`);
  for (const run of due) {
    const [a] = await db(`automations?id=eq.${run.automation_id}&select=*`);
    const [client] = await db(`clients?id=eq.${run.client_id}&select=id,name,fb_page_id`);
    if (!a || !client?.fb_page_id) continue;
    await patch('automation_runs', `id=eq.${run.id}`, { wait_until: null });
    try { await runFrom({ a, run: { ...run, wait_until: null }, token: await pageToken(client.fb_page_id), viaComment: false, client }, run.node_id); }
    catch (e) { await event(a, run, 'erro', (e as Error).message); }
  }
  return due.length;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (url.searchParams.get('hub.mode') === 'subscribe' && VERIFY && url.searchParams.get('hub.verify_token') === VERIFY) return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 });
    return new Response('Token de verificação inválido', { status: 403 });
  }
  const raw = await req.text();
  let body: Obj = {};
  try { body = JSON.parse(raw || '{}'); } catch { return json({ error: 'JSON inválido' }, 400); }
  try {
    if (body.tick) return json({ ok: true, continuadas: await tick() });
    if (body.action === 'media') {
      // últimas publicações do Instagram do cliente, para escolher em quais a automação vale
      const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
      if (!u.ok) return json({ error: 'Entre no CRM.' }, 401);
      const [c] = await db(`clients?id=eq.${encodeURIComponent(body.client_id)}&select=ig_user_id,fb_page_id`);
      if (!c?.ig_user_id) return json({ error: 'Este cliente ainda não tem o Instagram vinculado (Redes conectadas).' }, 400);
      const token = c.fb_page_id ? await pageToken(c.fb_page_id).catch(() => META) : META;
      const d = await graph(token, `/${c.ig_user_id}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments_count&limit=30${body.after ? `&after=${encodeURIComponent(body.after)}` : ''}`);
      return json({ media: d.data ?? [], after: d.paging?.cursors?.after ?? null });
    }
    if (body.action === 'subscribe') {
      // liga o envio de eventos da página do cliente para o app (o CRM chama com login)
      const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
      if (!u.ok) return json({ error: 'Entre no CRM.' }, 401);
      const [c] = await db(`clients?id=eq.${encodeURIComponent(body.client_id)}&select=fb_page_id,ig_user_id`);
      if (!c?.fb_page_id) return json({ error: 'Vincule o Instagram e a página do Facebook do cliente primeiro (Redes conectadas).' }, 400);
      const token = await pageToken(c.fb_page_id);
      await graph(token, `/${c.fb_page_id}/subscribed_apps?subscribed_fields=feed,messages,messaging_postbacks`, {}, 'POST');
      return json({ ok: true });
    }
    if (!(await validSignature(req, raw))) return json({ error: 'Assinatura inválida (confira o META_APP_SECRET).' }, 401);
    if (body.object === 'instagram' || body.object === 'page') for (const entry of body.entry ?? []) { try { await handleEntry(entry); } catch (e) { console.error(e); } }
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

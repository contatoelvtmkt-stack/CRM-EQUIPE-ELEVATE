// Supabase Edge Function: equipe
// Cadastro de pessoas da equipe pelo administrador/gestão, sem depender do e-mail de confirmação.
//   POST { action: 'create', name, email, password, role } → cria a conta já confirmada e com o cargo
//   POST { action: 'status' }                               → quais e-mails ainda não foram confirmados
//   POST { action: 'confirm', id }                          → confirma o e-mail de uma pessoa na hora
//   POST { action: 'resend', id }                           → reenvia o e-mail de confirmação
//   POST { action: 'password', id, password }               → define uma senha nova para a pessoa (só administrador)
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "equipe".
// Deixe "Enforce JWT verification" LIGADO (só quem está logado no CRM chama).
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Obj = Record<string, any>;
const H = (extra: Record<string, string> = {}) => ({ apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}), 'Content-Type': 'application/json', ...extra });
async function call(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}${path}`, { ...init, headers: H((init.headers as Record<string, string>) ?? {}) });
  const t = await r.text(); let d: any = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (!r.ok) throw Object.assign(new Error(d?.msg || d?.message || d?.error_description || d?.error || t || `erro ${r.status}`), { status: r.status });
  return d;
}
const db = (path: string, init: RequestInit = {}) => call(`/rest/v1/${path}`, init);
const admin = (path: string, init: RequestInit = {}) => call(`/auth/v1/admin/${path}`, init);

async function caller(req: Request): Promise<Obj | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt.startsWith('eyJ')) return null;
  const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!u.ok) return null;
  const { id } = await u.json();
  const [p] = await db(`profiles?id=eq.${id}&select=id,role,active,removed_at`);
  return p && p.active !== false && !p.removed_at ? p : null;
}
async function settings() { const [s] = await db('app_settings?id=eq.1&select=data').catch(() => [{}]); return s?.data ?? {}; }
const BASE = ['admin', 'gestora', 'designer_editor', 'editor_filmmaker', 'social_media', 'trafego'];
async function isManager(role: string) {
  if (role === 'admin') return true;
  const per = (await settings())?.perms?.manager;
  return (Array.isArray(per) ? per : ['admin', 'gestora']).includes(role);
}
async function roleOk(role: string) {
  if (BASE.includes(role)) return true;
  return ((await settings())?.roles ?? []).some((r: Obj) => r?.key === role);
}
const translate = (m: string) =>
  /already (been )?registered|already exists/i.test(m) ? 'Esse e-mail já tem conta. Ela foi atualizada com o cargo escolhido.'
  : /password/i.test(m) && /6|short|weak/i.test(m) ? 'A senha precisa ter pelo menos 6 caracteres.'
  : /invalid.*email|email.*invalid/i.test(m) ? 'E-mail inválido.'
  : /rate limit/i.test(m) ? 'O Supabase limitou o envio de e-mails por agora. Tente de novo em alguns minutos (ou use "Confirmar agora").'
  : m;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: 'Entre no CRM para continuar.' }, 401);
    if (!(await isManager(me.role))) return json({ error: 'Só a gestão cadastra pessoas na equipe.' }, 403);
    const b = await req.json().catch(() => ({}));

    if (b.action === 'create') {
      const name = String(b.name || '').trim().slice(0, 80), email = String(b.email || '').trim().toLowerCase(), role = String(b.role || '');
      if (!name || !email) return json({ error: 'Preencha nome e e-mail.' }, 400);
      if (String(b.password || '').length < 6) return json({ error: 'A senha precisa ter pelo menos 6 caracteres.' }, 400);
      if (!(await roleOk(role))) return json({ error: 'Escolha um cargo válido.' }, 400);
      if (role === 'admin' && me.role !== 'admin') return json({ error: 'Só o administrador cria outro administrador.' }, 403);
      let id: string | null = null, existed = false;
      try {
        const u = await admin('users', { method: 'POST', body: JSON.stringify({ email, password: b.password, email_confirm: true, user_metadata: { name } }) });
        id = u?.id ?? u?.user?.id ?? null;
      } catch (e) {
        if (!/already|exists|registered/i.test((e as Error).message)) throw e;
        existed = true;
        // acha a conta pelo e-mail na lista de usuários (o perfil pode não existir ou estar marcado como removido)
        for (let page = 1; page <= 20 && !id; page++) {
          const d = await admin(`users?page=${page}&per_page=200`);
          const users = d?.users ?? [];
          id = users.find((u: Obj) => String(u.email || '').toLowerCase() === email)?.id ?? null;
          if (users.length < 200) break;
        }
        if (!id) throw new Error('Esse e-mail já tem conta, mas não foi possível encontrá-la. Tente de novo em instantes.');
        const [p] = await db(`profiles?id=eq.${id}&select=role`);
        if (p?.role === 'admin' && me.role !== 'admin') return json({ error: 'Só o administrador altera um administrador.' }, 403);
        await admin(`users/${id}`, { method: 'PUT', body: JSON.stringify({ email_confirm: true, ...(me.role === 'admin' ? { password: b.password } : {}) }) });
      }
      if (!id) throw new Error('Não foi possível criar a conta.');
      // o perfil é criado pelo gatilho do banco; garante nome, cargo e acesso ativo
      await db('profiles?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id, email, name, role, active: true, removed_at: null }) });
      return json({ ok: true, id, existed, message: existed ? translate('already registered') : null });
    }

    if (b.action === 'status') {
      const out: Obj = {};
      for (let page = 1; page <= 10; page++) {
        const d = await admin(`users?page=${page}&per_page=200`);
        const users = d?.users ?? [];
        users.forEach((u: Obj) => { out[u.id] = { confirmed: !!(u.email_confirmed_at || u.confirmed_at), last_sign_in_at: u.last_sign_in_at || null }; });
        if (users.length < 200) break;
      }
      return json({ users: out });
    }

    if (b.action === 'confirm') {
      await admin(`users/${b.id}`, { method: 'PUT', body: JSON.stringify({ email_confirm: true }) });
      return json({ ok: true });
    }

    if (b.action === 'resend') {
      const u = await admin(`users/${b.id}`);
      const email = u?.email ?? u?.user?.email;
      if (!email) return json({ error: 'Pessoa sem e-mail.' }, 400);
      if (u?.email_confirmed_at || u?.user?.email_confirmed_at) return json({ ok: true, already: true });
      await call('/auth/v1/resend', { method: 'POST', body: JSON.stringify({ type: 'signup', email }) });
      return json({ ok: true, email });
    }

    if (b.action === 'password') {
      if (me.role !== 'admin') return json({ error: 'Só o administrador define a senha de outra pessoa.' }, 403);
      if (String(b.password || '').length < 6) return json({ error: 'A senha precisa ter pelo menos 6 caracteres.' }, 400);
      await admin(`users/${b.id}`, { method: 'PUT', body: JSON.stringify({ password: b.password, email_confirm: true }) });
      return json({ ok: true });
    }
    return json({ error: 'Ação desconhecida.' }, 400);
  } catch (e) {
    console.error('equipe', e);
    return json({ error: translate((e as Error).message) }, 500);
  }
});

// Supabase Edge Function: contaazul
// Sincroniza o Financeiro e os Clientes do CRM com a Conta Azul, nos dois sentidos.
//   CRM:        POST { action: 'start', return_to }   → { url }  (abre o login da Conta Azul; só administrador)
//   Conta Azul: GET  ?code=…&state=…                  → salva o acesso e volta para o CRM
//   CRM:        POST { action: 'options' }            → contas financeiras e categorias (para as configurações)
//   CRM:        POST { action: 'config', config }     → salva as configurações
//   CRM:        POST { action: 'sync', full? }        → sincroniza agora
//   CRM:        POST { action: 'disconnect' }
//   cron:       POST { tick: true }                   → sincroniza (a cada 5 minutos, ver sql/cron.sql)
//
// Como funciona:
//   CRM → Conta Azul: o banco marca (ca_dirty) o que a equipe cria ou muda. A função envia: clientes viram
//     pessoas (perfil Cliente); receitas viram contas a receber; custos viram contas a pagar; "Pago" vira baixa;
//     "Cancelado" vira perda. Antes de criar, procura um lançamento igual (mesmo valor, cliente e vencimento
//     próximo) para não duplicar o que já existia na Conta Azul.
//   Conta Azul → CRM: traz as contas a receber/pagar e os clientes alterados desde a última sincronização.
//     A cada 6 horas faz uma conferência completa e remove do CRM o que foi excluído na Conta Azul.
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "contaazul"
// Em "Details", desligue "Enforce JWT verification" (a Conta Azul volta sem login do Supabase; a função confere sozinha).
// Secrets: CONTAAZUL_CLIENT_ID e CONTAAZUL_CLIENT_SECRET (Portal do Desenvolvedor da Conta Azul → seu aplicativo).
// Opcional: APP_ORIGINS = endereços do CRM separados por vírgula (ex.: https://crm.seudominio.com.br).

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '');
const CID = clean(Deno.env.get('CONTAAZUL_CLIENT_ID'));
const CSECRET = clean(Deno.env.get('CONTAAZUL_CLIENT_SECRET'));
const REDIRECT = `${URL_}/functions/v1/contaazul`;
const API = 'https://api-v2.contaazul.com';
const ORIGINS = clean(Deno.env.get('APP_ORIGINS')).split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
const allowedReturn = (u: string) =>
  ORIGINS.some((o) => u === o || u.startsWith(o + '/')) ||
  [/^https:\/\/crm\.elvtmkt\.com\.br(\/|$)/, /^https:\/\/crm-equipe-elevate\.vercel\.app\//, /^https:\/\/[a-z0-9-]+\.github\.io\//, /^http:\/\/localhost(:\d+)?\//].some((re) => re.test(u));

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
const patch = (path: string, body: Obj) => db(path, { method: 'PATCH', body: JSON.stringify(body), headers: { Prefer: 'return=representation' } });
const insert = (table: string, body: Obj) => db(table, { method: 'POST', body: JSON.stringify(body), headers: { Prefer: 'return=representation' } });
async function caller(req: Request): Promise<Obj | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || !jwt.startsWith('eyJ')) return null;
  const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!u.ok) return null;
  const { id } = await u.json();
  const [p] = await db(`profiles?id=eq.${id}&select=id,name,role,active,removed_at`);
  return p && p.active !== false && !p.removed_at && p.role !== 'pendente' ? p : null;
}

// ---------- estado assinado (protege o retorno da Conta Azul) ----------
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

// ---------- datas (a Conta Azul usa o horário de São Paulo) ----------
const spNow = (ms = Date.now()) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 19);
const todayBR = () => spNow().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const monthStart = () => todayBR().slice(0, 8) + '01';

// ---------- Conta Azul: acesso ----------
async function tokenRequest(form: Record<string, string>) {
  const r = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${CID}:${CSECRET}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw Object.assign(new Error(d.error_description || d.error || `Conta Azul respondeu ${r.status}`), { code: d.error });
  return d;
}
let CONN: Obj | null = null;
async function conn() {
  if (CONN) return CONN;
  const [row] = await db('contaazul_conn?id=eq.1&select=*');
  if (!row) throw new Error('A Conta Azul ainda não foi conectada. O administrador conecta em Financeiro → Conta Azul.');
  return (CONN = row);
}
async function token() {
  const c = await conn();
  if (c.access_token && c.expires_at && new Date(c.expires_at).getTime() - Date.now() > 120e3) return c.access_token;
  let d: Obj;
  try { d = await tokenRequest({ grant_type: 'refresh_token', refresh_token: c.refresh_token }); }
  catch (e) {
    if (/invalid_(grant|refresh_token)/.test(String((e as Obj).code || (e as Error).message))) {
      await patch('contaazul_conn?id=eq.1', { last_error: 'O acesso à Conta Azul expirou. O administrador precisa conectar de novo em Financeiro → Conta Azul.' });
      throw new Error('O acesso à Conta Azul expirou. Conecte de novo em Financeiro → Conta Azul.');
    }
    throw e;
  }
  // a Conta Azul troca o refresh_token a cada renovação: guarda o novo
  const upd = { access_token: d.access_token, refresh_token: d.refresh_token || c.refresh_token, expires_at: new Date(Date.now() + (Number(d.expires_in) || 3600) * 1000).toISOString() };
  await patch('contaazul_conn?id=eq.1', upd);
  Object.assign(c, upd);
  return d.access_token;
}
async function ca(path: string, init: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const url = `${API}${path}${q.toString() ? '?' + q : ''}`;
  for (let tries = 0; ; tries++) {
    const r = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    });
    if (r.status === 429 && tries < 3) { await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1))); continue; }
    if (r.status === 401 && tries === 0 && CONN) { CONN.expires_at = null; continue; }
    const t = await r.text();
    let d: any = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
    if (r.status === 404) return null;
    if (!r.ok) {
      const msg = (d && (d.error || d.message || d.mensagem || (Array.isArray(d.errors) && d.errors.map((x: Obj) => x.message || x.mensagem || x).join('; ')))) || t || `erro ${r.status}`;
      throw new Error(`Conta Azul (${r.status}): ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`.slice(0, 500));
    }
    return d;
  }
}
// lista paginada (a Conta Azul devolve "itens" ou "items")
async function all(path: string, query: Obj, size = 50, max = 60) {
  const out: Obj[] = [];
  let total = Infinity;
  for (let pagina = 1; pagina <= max && out.length < total; pagina++) {
    const d = await ca(path, { query: { ...query, pagina, tamanho_pagina: size } });
    const items = (d?.itens ?? d?.items ?? (Array.isArray(d) ? d : [])) as Obj[];
    total = Number(d?.itens_totais ?? d?.totalItems ?? items.length) || items.length;
    out.push(...items);
    if (items.length < size) break;
  }
  return { items: out, complete: out.length >= total || total === Infinity };
}

// ---------- referências (categorias, conta financeira, pessoas padrão) ----------
let CATS: Obj[] | null = null;
async function categories() {
  if (!CATS) CATS = (await all('/v1/financeiro/categorias', { apenas_filhos: true }, 100, 10)).items;
  return CATS;
}
const norm = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
async function categoryFor(kind: string, name: string) {
  const tipo = kind === 'receita' ? 'RECEITA' : 'DESPESA';
  const list = (await categories()).filter((c) => !c.tipo || c.tipo === tipo);
  const cfg = (await conn()).config ?? {};
  const byName = list.find((c) => norm(c.nome) === norm(name));
  const def = list.find((c) => c.id === (kind === 'receita' ? cfg.cat_receita : cfg.cat_custo));
  const cat = byName ?? def ?? list[0];
  if (!cat) throw new Error(`Nenhuma categoria de ${tipo === 'RECEITA' ? 'receita' : 'despesa'} na Conta Azul.`);
  return cat.id;
}
async function financialAccount() {
  const c = await conn();
  if (c.config?.conta_financeira) return c.config.conta_financeira;
  const { items } = await all('/v1/financeiro/contas-financeiras', { apenas_ativo: true }, 50, 4);
  const acc = items.find((a) => a.conta_padrao) ?? items[0];
  if (!acc) throw new Error('Nenhuma conta financeira ativa na Conta Azul.');
  return acc.id;
}
async function saveConfig(extra: Obj) {
  const c = await conn();
  c.config = { ...(c.config ?? {}), ...extra };
  await patch('contaazul_conn?id=eq.1', { config: c.config });
}
// pessoa genérica para lançamentos sem cliente (receita) e para custos (fornecedor)
async function defaultPerson(perfil: 'Cliente' | 'Fornecedor') {
  const key = perfil === 'Cliente' ? 'pessoa_cliente' : 'pessoa_fornecedor';
  const c = await conn();
  if (c.config?.[key]) return c.config[key];
  const nome = perfil === 'Cliente' ? 'Clientes diversos (CRM)' : 'Fornecedores diversos (CRM)';
  const found = (await ca('/v1/pessoas', { query: { busca: nome, tipo_perfil: perfil, tamanho_pagina: 10 } }))?.items?.find((p: Obj) => norm(p.nome) === norm(nome));
  const id = found?.id ?? (await ca('/v1/pessoas', { method: 'POST', body: { nome, tipo_pessoa: 'Jurídica', perfis: [{ tipo_perfil: perfil }], ativo: true } }))?.id;
  if (!id) throw new Error(`Não foi possível criar "${nome}" na Conta Azul.`);
  await saveConfig({ [key]: id });
  return id;
}

// ---------- CRM → Conta Azul: clientes ----------
const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');
function personBody(cl: Obj) {
  const doc = digits(cl.document);
  const b: Obj = { nome: cl.name, ativo: cl.active !== false && !cl.removed_at };
  if (doc.length === 11) { b.tipo_pessoa = 'Física'; b.cpf = doc; } else { b.tipo_pessoa = 'Jurídica'; if (doc.length === 14) b.cnpj = doc; }
  if (cl.email) b.email = cl.email;
  if (cl.phone) b.telefone_celular = cl.phone;
  return b;
}
async function pushClient(cl: Obj) {
  const stamp = { ca_dirty: false, ca_error: null, ca_synced_at: new Date().toISOString() };
  try {
    let id = cl.ca_id as string | null;
    const gone = !!cl.removed_at || cl.active === false;
    if (!id) {
      if (cl.removed_at) { await patch(`clients?id=eq.${cl.id}`, stamp); return; }
      // já existe na Conta Azul com o mesmo nome? então só liga os dois
      const found = (await ca('/v1/pessoas', { query: { busca: cl.name, tipo_perfil: 'Cliente', tamanho_pagina: 20 } }))?.items?.find((p: Obj) => norm(p.nome) === norm(cl.name));
      const taken = found ? (await db(`clients?ca_id=eq.${encodeURIComponent(found.id)}&select=id`)).length : 0;
      if (found && !taken) id = found.id;
      else id = (await ca('/v1/pessoas', { method: 'POST', body: { ...personBody(cl), perfis: [{ tipo_perfil: 'Cliente' }] } }))?.id;
      if (!id) throw new Error('A Conta Azul não devolveu o código do cliente.');
      await patch(`clients?id=eq.${cl.id}`, { ...stamp, ca_id: id });
      if (!found || taken) return;
    }
    const b = personBody(cl);
    delete b.tipo_pessoa;
    await ca(`/v1/pessoas/${id}`, { method: 'PATCH', body: b });
    if (gone) await ca('/v1/pessoas/inativar', { method: 'POST', body: { uuids: [id] } }).catch(() => null);
    await patch(`clients?id=eq.${cl.id}`, stamp);
  } catch (e) {
    await patch(`clients?id=eq.${cl.id}`, { ca_error: (e as Error).message.slice(0, 400) });
  }
}
async function clientCaId(clientId: string | null) {
  if (!clientId) return defaultPerson('Cliente');
  let [cl] = await db(`clients?id=eq.${clientId}&select=*`);
  if (!cl) return defaultPerson('Cliente');
  if (!cl.ca_id) { await pushClient(cl); [cl] = await db(`clients?id=eq.${clientId}&select=*`); }
  if (!cl.ca_id) throw new Error(`O cliente "${cl.name}" ainda não foi para a Conta Azul: ${cl.ca_error || 'tente de novo'}`);
  return cl.ca_id as string;
}

// ---------- CRM → Conta Azul: lançamentos ----------
const listPath = (kind: string) => kind === 'receita' ? '/v1/financeiro/contas-a-receber' : '/v1/financeiro/contas-a-pagar';
const money = (n: unknown) => Math.round(Number(n) * 100) / 100;
async function pushEntry(e: Obj) {
  const stamp = { ca_dirty: false, ca_error: null, ca_synced_at: new Date().toISOString() };
  try {
    const conta = await financialAccount();
    let parcelaId = e.ca_parcela_id as string | null;
    const pessoa = e.kind === 'receita' ? await clientCaId(e.client_id) : await defaultPerson('Fornecedor');
    if (!parcelaId) {
      // procura um lançamento igual que já exista na Conta Azul (evita duplicar)
      const near = await ca(listPath(e.kind), { query: {
        data_vencimento_de: addDays(e.due_date, -3), data_vencimento_ate: addDays(e.due_date, 3),
        valor_de: money(e.amount).toFixed(2), valor_ate: money(e.amount).toFixed(2), tamanho_pagina: 20, pagina: 1,
        ...(e.kind === 'receita' ? { ids_clientes: pessoa } : {})
      } });
      for (const it of (near?.itens ?? []) as Obj[]) {
        const used = (await db(`finance_entries?ca_parcela_id=eq.${encodeURIComponent(it.id)}&select=id`)).length;
        if (!used) { parcelaId = it.id; break; }
      }
      if (!parcelaId) {
        const desc = (e.description || e.category || (e.kind === 'receita' ? 'Receita' : 'Custo')).slice(0, 200);
        const body: Obj = {
          descricao: desc, data_competencia: e.competence || e.due_date, valor: money(e.amount), conta_financeira: conta,
          observacao: e.notes || undefined, referencia_externa: e.id,
          rateio: [{ id_categoria: await categoryFor(e.kind, e.category), valor: money(e.amount) }],
          condicao_pagamento: { parcelas: [{ descricao: desc, data_vencimento: e.due_date, conta_financeira: conta, detalhe_valor: { valor_bruto: money(e.amount) } }] }
        };
        body[e.kind === 'receita' ? 'id_cliente' : 'id_fornecedor'] = pessoa;
        const made = await ca(listPath(e.kind), { method: 'POST', body });
        parcelaId = made?.condicao_pagamento?.parcelas?.[0]?.id ?? null;
        await patch(`finance_entries?id=eq.${e.id}`, { ca_evento_id: made?.id ?? null, ca_parcela_id: parcelaId });
        if (!parcelaId) {
          // a parcela às vezes aparece só um instante depois
          const p = made?.id ? await ca('/v1/financeiro/parcelas', { query: { id_evento: made.id } }) : null;
          parcelaId = Array.isArray(p) && p[0]?.id ? p[0].id : null;
          if (!parcelaId) { await patch(`finance_entries?id=eq.${e.id}`, { ca_error: 'Criado na Conta Azul; aguardando a parcela para terminar.' }); return; }
          await patch(`finance_entries?id=eq.${e.id}`, { ca_parcela_id: parcelaId });
        }
      } else {
        await patch(`finance_entries?id=eq.${e.id}`, { ca_parcela_id: parcelaId });
      }
    }
    // atualiza valor, vencimento e descrição; depois acerta a situação (pago, a pagar, cancelado)
    let p = await ca(`/v1/financeiro/parcelas/${parcelaId}`);
    if (!p) { await patch(`finance_entries?id=eq.${e.id}`, { ...stamp, ca_parcela_id: null, ca_evento_id: null, ca_dirty: true, ca_error: 'Não encontrado na Conta Azul; será criado de novo.' }); return; }
    const bruto = money(p.valor_composicao?.valor_bruto ?? p.valor_total_liquido ?? e.amount);
    const baixas = (p.baixas ?? []) as Obj[];
    const desc = (e.description || e.category || '').slice(0, 200);
    if ((bruto !== money(e.amount) && !baixas.length) || p.data_vencimento !== e.due_date || (desc && p.descricao !== desc)) {
      const body: Obj = { versao: p.versao, vencimento: e.due_date, descricao: desc || p.descricao };
      if (!baixas.length) body.composicao_valor = { valor_bruto: money(e.amount) };
      p = (await ca(`/v1/financeiro/parcelas/${parcelaId}`, { method: 'PATCH', body })) ? await ca(`/v1/financeiro/parcelas/${parcelaId}`) : p;
    }
    const lost = /PERDIDO|CANCELADO/.test(String(p.status ?? ''));
    if (e.status === 'pago' && !(p.baixas ?? []).length) {
      await ca('/v1/financeiro/baixas', { method: 'POST', body: {
        id_parcela: parcelaId, data_pagamento: e.paid_at || todayBR(), conta_financeira: p.id_conta_financeira || p.conta_financeira?.id || conta,
        composicao_valor: { valor_bruto: money(p.nao_pago || e.amount) }
      } });
    } else if (e.status === 'pendente' && (p.baixas ?? []).length) {
      for (const b of p.baixas as Obj[]) await ca(`/v1/financeiro/baixas/${b.id}`, { method: 'DELETE' });
    } else if (e.status === 'cancelado' && !lost) {
      await ca(`/v1/financeiro/parcelas/${parcelaId}`, { method: 'PATCH', body: { versao: p.versao, perda: { data: todayBR(), valor: money(p.nao_pago ?? e.amount) } } });
    }
    await patch(`finance_entries?id=eq.${e.id}`, stamp);
  } catch (err) {
    await patch(`finance_entries?id=eq.${e.id}`, { ca_error: (err as Error).message.slice(0, 400) });
  }
}

// ---------- Conta Azul → CRM ----------
type ClientMap = { byCa: Map<string, string>; byName: Map<string, Obj> };
async function clientMap(): Promise<ClientMap> {
  const rows = await db('clients?removed_at=is.null&select=id,name,ca_id');
  return { byCa: new Map(rows.filter((r: Obj) => r.ca_id).map((r: Obj) => [r.ca_id, r.id])), byName: new Map(rows.filter((r: Obj) => !r.ca_id).map((r: Obj) => [norm(r.name), r])) };
}
async function upsertPerson(p: Obj, map: ClientMap, create: boolean) {
  const now = new Date().toISOString();
  const fields = { name: String(p.nome || '').slice(0, 80) || 'Cliente', email: p.email || null, phone: p.telefone || p.telefone_celular || null, document: p.documento || null, active: p.ativo !== false };
  const id = map.byCa.get(p.id);
  if (id) {
    const [cur] = await db(`clients?id=eq.${id}&select=ca_dirty`);
    if (!cur?.ca_dirty) await patch(`clients?id=eq.${id}`, { ...fields, ca_synced_at: now, ca_error: null });
    return id;
  }
  const same = map.byName.get(norm(p.nome));
  if (same) {
    await patch(`clients?id=eq.${same.id}`, { ca_id: p.id, ca_synced_at: now, ca_dirty: false, email: fields.email, phone: fields.phone, document: fields.document });
    map.byName.delete(norm(p.nome)); map.byCa.set(p.id, same.id);
    return same.id;
  }
  if (!create || p.ativo === false) return null;
  const [row] = await insert('clients', { ...fields, ca_id: p.id, ca_synced_at: now, ca_dirty: false });
  map.byCa.set(p.id, row.id);
  return row.id;
}
const isPaid = (it: Obj) => (Number(it.pago) > 0 && Number(it.nao_pago ?? 0) <= 0.009) || /^(RECEBIDO|PAGO|QUITADO|ACQUITTED|PAID)$/i.test(String(it.status));
const isLost = (it: Obj) => /PERDIDO|LOST|CANCEL/i.test(String(it.status));
async function upsertItem(it: Obj, kind: 'receita' | 'custo', map: ClientMap, stats: Obj) {
  const [cur] = await db(`finance_entries?ca_parcela_id=eq.${encodeURIComponent(it.id)}&select=*`);
  if (cur?.ca_dirty) return;
  const status = isLost(it) ? 'cancelado' : isPaid(it) ? 'pago' : 'pendente';
  let paid_at: string | null = null;
  if (status === 'pago') {
    paid_at = cur?.status === 'pago' && cur.paid_at ? cur.paid_at : null;
    if (!paid_at) {
      const p = await ca(`/v1/financeiro/parcelas/${it.id}`).catch(() => null);
      paid_at = ((p?.baixas ?? []) as Obj[]).map((b) => b.data_pagamento).filter(Boolean).sort().pop() || it.data_vencimento || todayBR();
    }
  }
  const party = kind === 'receita' ? it.cliente : it.fornecedor;
  let client_id: string | null = cur?.client_id ?? null;
  if (kind === 'receita' && party?.id) {
    const cfg = (await conn()).config ?? {};
    if (party.id === cfg.pessoa_cliente) client_id = null;
    else client_id = map.byCa.get(party.id) ?? await upsertPerson({ id: party.id, nome: party.nome, ativo: true }, map, cfg.importar_clientes !== false) ?? client_id;
  }
  const row: Obj = {
    kind, description: String(it.descricao || '').slice(0, 140), category: it.categorias?.[0]?.nome || cur?.category || '',
    amount: money(it.total ?? (Number(it.pago || 0) + Number(it.nao_pago || 0))), due_date: it.data_vencimento || cur?.due_date || todayBR(),
    competence: it.data_competencia || cur?.competence || null, status, paid_at, client_id, ca_party: party?.nome || null,
    ca_parcela_id: it.id, ca_synced_at: new Date().toISOString(), ca_dirty: false, ca_error: null
  };
  if (cur) {
    if (cur.source === 'plano') { delete row.description; delete row.category; delete row.competence; }
    await patch(`finance_entries?id=eq.${cur.id}`, row); stats.updated++;
  } else { await insert('finance_entries', { ...row, source: 'contaazul' }); stats.created++; }
}

// ---------- sincronização ----------
async function sync(full: boolean) {
  const started = Date.now();
  const budget = () => Date.now() - started < 110e3;
  const lockUntil = new Date(Date.now() - 4 * 60e3).toISOString();
  const got = await patch(`contaazul_conn?id=eq.1&or=(sync_lock.is.null,sync_lock.lt.%22${lockUntil}%22)`, { sync_lock: new Date().toISOString() });
  if (!got?.length) return { busy: true };
  CONN = got[0];
  const c = CONN!;
  const cfg = c.config ?? {};
  const desde = cfg.desde || monthStart();
  const stats: Obj = { clients_sent: 0, entries_sent: 0, created: 0, updated: 0, removed: 0, errors: 0 };
  full = full || !c.last_full_at || Date.now() - new Date(c.last_full_at).getTime() > 6 * 3600e3;
  try {
    // 1) CRM → Conta Azul
    const dirtyClients = await db('clients?ca_dirty=is.true&select=*&order=created_at&limit=40');
    for (const cl of dirtyClients) { if (!budget()) break; await pushClient(cl); stats.clients_sent++; }
    const dirty = await db(`finance_entries?ca_dirty=is.true&due_date=gte.${desde}&select=*&order=due_date&limit=60`);
    for (const e of dirty) { if (!budget()) break; await pushEntry(e); stats.entries_sent++; }

    // 2) Conta Azul → CRM
    const map = await clientMap();
    const sinceMs = new Date(c.last_sync_at || c.connected_at).getTime() - 10 * 60e3;
    const since = full ? null : spNow(sinceMs);
    // clientes novos/alterados na Conta Azul depois da conexão (a API aceita no máximo 365 dias por consulta)
    const pFrom = spNow(Math.max(new Date(c.connected_at).getTime() - 60e3, full ? 0 : sinceMs, Date.now() - 364 * 864e5));
    const people = await all('/v1/pessoas', { tipo_perfil: 'Cliente', data_alteracao_de: pFrom, data_alteracao_ate: spNow() }, 100, 10);
    for (const p of people.items) { if (!budget()) break; if (p.id !== cfg.pessoa_cliente) await upsertPerson(p, map, cfg.importar_clientes !== false); }
    if (full && map.byName.size) {
      // liga clientes do CRM que já existiam na Conta Azul (pelo nome), sem importar o histórico inteiro
      const everyone = await all('/v1/pessoas', { tipo_perfil: 'Cliente' }, 200, 10);
      for (const p of everyone.items) if (map.byName.has(norm(p.nome))) await upsertPerson(p, map, false);
    }
    const seen = new Set<string>();
    let complete = true;
    for (const kind of ['receita', 'custo'] as const) {
      const windows: Obj[] = [];
      if (since) windows.push({ data_alteracao_de: since, data_alteracao_ate: spNow() });
      else for (let a = desde; a <= addDays(todayBR(), 365); a = addDays(a, 365)) windows.push({ data_vencimento_de: a, data_vencimento_ate: addDays(a, 364) });
      for (const w of windows) {
        if (!budget()) { complete = false; break; }
        const r = await all(listPath(kind), w, 50, 40);
        complete &&= r.complete;
        for (const it of r.items) {
          if (!budget()) { complete = false; break; }
          if (!it.id || (it.data_vencimento && it.data_vencimento < desde)) continue;
          seen.add(it.id);
          try { await upsertItem(it, kind, map, stats); } catch { stats.errors++; }
        }
      }
    }
    // 3) conferência completa: o que foi excluído na Conta Azul sai do CRM
    if (full && complete) {
      const linked = await db(`finance_entries?ca_parcela_id=not.is.null&ca_dirty=is.false&due_date=gte.${desde}&due_date=lte.${addDays(todayBR(), 729)}&select=id,ca_parcela_id`);
      for (const e of linked) if (!seen.has(e.ca_parcela_id)) {
        const still = await ca(`/v1/financeiro/parcelas/${e.ca_parcela_id}`).catch(() => ({}));
        if (still === null) { await db(`finance_entries?id=eq.${e.id}`, { method: 'DELETE' }); stats.removed++; }
      }
    }
    stats.errors += (await db('finance_entries?ca_error=not.is.null&select=id')).length;
    await patch('contaazul_conn?id=eq.1', {
      sync_lock: null, last_sync_at: new Date(started).toISOString(), last_error: null, last_result: stats,
      ...(full && complete ? { last_full_at: new Date(started).toISOString() } : {})
    });
    return { ok: true, full, ...stats };
  } catch (e) {
    await patch('contaazul_conn?id=eq.1', { sync_lock: null, last_error: (e as Error).message.slice(0, 500) }).catch(() => {});
    throw e;
  }
}

// ---------- retorno do login ----------
async function callback(url: URL) {
  const st = await readState(url.searchParams.get('state') ?? '');
  const back = (r: string, status: string) => Response.redirect(`${r}${r.includes('?') ? '&' : '?'}contaazul=${status}`, 302);
  if (!st) return new Response('Link expirado. Volte ao CRM e clique em Conectar Conta Azul de novo.', { status: 400 });
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return back(st.r, 'cancelado');
  try {
    const d = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '', redirect_uri: REDIRECT });
    const [old] = await db('contaazul_conn?id=eq.1&select=config');
    const config = { desde: monthStart(), importar_clientes: true, ...(old?.config ?? {}) };
    await db('contaazul_conn?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ id: 1, access_token: d.access_token, refresh_token: d.refresh_token, expires_at: new Date(Date.now() + (Number(d.expires_in) || 3600) * 1000).toISOString(), connected_by: st.u, connected_at: new Date().toISOString(), config, last_error: null, sync_lock: null })
    });
    CONN = null;
    try {
      const me = await ca('/v1/pessoas/conta-conectada');
      const company = me?.razao_social || me?.nome_fantasia || me?.nome || me?.empresa?.nome || null;
      if (company) await patch('contaazul_conn?id=eq.1', { company: String(company).slice(0, 120) });
    } catch { /* o nome da empresa é só para exibir */ }
    // o que já está no CRM a partir da data inicial vai para a Conta Azul (sem duplicar o que já existe lá)
    await patch(`finance_entries?ca_parcela_id=is.null&due_date=gte.${config.desde}`, { ca_dirty: true }).catch(() => {});
    await patch('clients?ca_id=is.null&removed_at=is.null&active=is.true', { ca_dirty: true }).catch(() => {});
    return back(st.r, 'ok');
  } catch (e) {
    console.error('contaazul callback', e);
    return back(st.r, 'erro');
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  try {
    if (req.method === 'GET') return await callback(url);
    const body = await req.json().catch(() => ({}));
    if (body.tick) {
      const [row] = await db('contaazul_conn?id=eq.1&select=id');
      if (!row) return json({ ok: true, connected: false });
      return json(await sync(false));
    }
    if (!CID || !CSECRET) return json({ error: 'Faltam os secrets CONTAAZUL_CLIENT_ID e CONTAAZUL_CLIENT_SECRET no Supabase.' }, 400);
    const me = await caller(req);
    if (!me) return json({ error: 'Entre no CRM para continuar.' }, 401);
    if (me.role !== 'admin') return json({ error: 'Só o administrador mexe na conexão com a Conta Azul.' }, 403);
    switch (body.action) {
      case 'start': {
        const r = String(body.return_to || '');
        if (!allowedReturn(r)) return json({ error: 'Endereço de retorno não permitido. Coloque o endereço do CRM no secret APP_ORIGINS.' }, 400);
        const state = await signState({ u: me.id, r, t: Date.now() });
        const q = `response_type=code&client_id=${encodeURIComponent(CID)}&redirect_uri=${encodeURIComponent(REDIRECT)}&state=${encodeURIComponent(state)}&scope=openid+profile+aws.cognito.signin.user.admin`;
        return json({ url: `https://login.contaazul.com/#/oauth/authorize?${q}` });
      }
      case 'disconnect':
        await db('contaazul_conn?id=eq.1', { method: 'DELETE' });
        return json({ ok: true });
      case 'options': {
        const [accs, cats] = await Promise.all([all('/v1/financeiro/contas-financeiras', { apenas_ativo: true }, 50, 4), categories()]);
        return json({
          contas: accs.items.map((a) => ({ id: a.id, nome: a.nome, padrao: !!a.conta_padrao })),
          receitas: cats.filter((x) => x.tipo === 'RECEITA').map((x) => ({ id: x.id, nome: x.nome })),
          custos: cats.filter((x) => x.tipo === 'DESPESA').map((x) => ({ id: x.id, nome: x.nome }))
        });
      }
      case 'config': {
        const allowed = ['conta_financeira', 'cat_receita', 'cat_custo', 'desde', 'importar_clientes'];
        const cfg = Object.fromEntries(Object.entries(body.config ?? {}).filter(([k]) => allowed.includes(k)));
        if (cfg.desde && !/^\d{4}-\d{2}-\d{2}$/.test(String(cfg.desde))) return json({ error: 'Data inicial inválida.' }, 400);
        const before = (await conn()).config?.desde;
        await saveConfig(cfg);
        if (cfg.desde && before && cfg.desde < before) await patch(`finance_entries?ca_parcela_id=is.null&due_date=gte.${cfg.desde}&due_date=lt.${before}`, { ca_dirty: true }).catch(() => {});
        return json({ ok: true });
      }
      case 'sync':
        return json(await sync(!!body.full));
      case 'retry':
        await patch('finance_entries?ca_error=not.is.null', { ca_dirty: true, ca_error: null });
        await patch('clients?ca_error=not.is.null', { ca_dirty: true, ca_error: null });
        return json(await sync(false));
      default:
        return json({ error: 'Ação desconhecida.' }, 400);
    }
  } catch (e) {
    console.error('contaazul', e);
    return json({ error: (e as Error).message }, 500);
  }
});

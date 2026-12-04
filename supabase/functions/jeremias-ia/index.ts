// Supabase Edge Function: jeremias-ia
// O assistente do CRM (Jeremias IA), com um agente para cada função da empresa, usando o Google Gemini (plano gratuito).
//   CRM: POST { chat_id?: string, agent?: string, message: string }  → { chat_id, title, reply }
//
// Publicar: Supabase → Edge Functions → Deploy a new function → Via Editor → nome "jeremias-ia"
// Em "Details", desligue "Enforce JWT verification" (a função confere o login sozinha).
// Secrets: GEMINI_API_KEY (crie grátis em aistudio.google.com → Get API key). Opcional: GEMINI_MODEL.

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; } })();
const GEMINI = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
const GROQ = (Deno.env.get('GROQ_API_KEY') ?? '').trim();
// do mais rápido para o mais completo; se um estiver sobrecarregado (503) ou no limite (429), tenta o próximo
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-flash-latest'];
// descobre os modelos "flash" disponíveis para a chave (os nomes mudam com o tempo)
let modelCache: { t: number; v: string[] } | null = null;
async function geminiModels(): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.t < 6 * 3600e3) return modelCache.v;
  let found: string[] = [];
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': GEMINI } });
    const d = await r.json();
    const ver = (n: string) => Number((n.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    found = (d.models || [])
      .filter((m: Obj) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m: Obj) => String(m.name).replace(/^models\//, ''))
      .filter((n: string) => /flash/.test(n) && !/image|tts|audio|live|thinking|exp|preview|embedding|8b/.test(n))
      .sort((a: string, b: string) => (/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0) || ver(b) - ver(a));
  } catch { /* usa a lista fixa */ }
  const v = [...new Set([Deno.env.get('GEMINI_MODEL'), ...found.slice(0, 4), ...FALLBACK_MODELS].filter(Boolean))] as string[];
  modelCache = { t: Date.now(), v };
  return v;
}
const DAILY_LIMIT = Number(Deno.env.get('JEREMIAS_LIMITE_DIA') ?? 80); // mensagens por pessoa por dia

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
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
const insert = (table: string, row: Obj) => db(table, { method: 'POST', body: JSON.stringify(row), headers: { Prefer: 'return=representation' } }).then((r) => r[0]);

async function caller(req: Request): Promise<Obj | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || !jwt.startsWith('eyJ')) return null;
  const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!u.ok) return null;
  const { id } = await u.json();
  const [p] = await db(`profiles?id=eq.${id}&select=id,name,role,active,removed_at`);
  return p && p.active !== false && !p.removed_at && p.role !== 'pendente' ? p : null;
}

// ---------- permissões (as mesmas das Configurações) ----------
const PERM_DEFAULTS: Record<string, string[]> = { manager: ['admin', 'gestora'], reviewer: ['admin', 'gestora', 'social_media'], ads: ['admin', 'trafego'] };
const hasPerm = (settings: Obj, key: string, role: string) =>
  role === 'admin' || (Array.isArray(settings?.perms?.[key]) ? settings.perms[key] : PERM_DEFAULTS[key]).includes(role);

// ---------- agentes ----------
const AGENTS: Record<string, { name: string; focus: string }> = {
  admin: { name: 'Agente - Administração', focus: 'visão geral da agência, prioridades, organização do time, processos, atendimento a clientes, decisões de negócio e uso das Configurações do CRM' },
  gestora: { name: 'Agente - Gestão de projetos', focus: 'planejamento de demandas, prazos, distribuição de tarefas, acompanhamento do Kanban, aprovação com clientes, resumos para reuniões e comunicação com clientes' },
  designer_editor: { name: 'Agente - Designer / Editor', focus: 'direção de arte, ideias visuais, roteiros e cortes de vídeo, referências, especificações de formatos (feed, carrossel, Reels, story), briefings visuais e organização das entregas' },
  editor_filmmaker: { name: 'Agente - Editor / Filmmaker', focus: 'captação e edição de vídeo: roteiros, decupagem, planos e enquadramentos, iluminação e áudio na gravação, cortes para Reels, TikTok e YouTube, trilhas, legendas, cor, organização dos arquivos e prazos de entrega' },
  social_media: { name: 'Agente - Social Media', focus: 'legendas, roteiros de Reels, ideias de pauta, calendário editorial, hashtags, chamadas para ação, análise de métricas do Instagram e Facebook e respostas a clientes' },
  trafego: { name: 'Agente - Tráfego pago', focus: 'campanhas no Meta Ads, públicos, criativos e textos de anúncio, leitura de métricas (CPM, CTR, custo por resultado, frequência), otimização de verba e saldos das contas de anúncios' }
};
const canUseAgent = (role: string, agent: string) => role === 'admin' || role === 'gestora' || role === agent;
// funções criadas pelo administrador (app_settings.data.roles) ganham um agente com o nome delas
function agentOf(key: string, settings: Obj) {
  if (AGENTS[key]) return AGENTS[key];
  const r = (settings?.roles || []).find((x: Obj) => x?.key === key);
  return r ? { name: `Agente - ${r.label}`, focus: `o dia a dia da função ${r.label} na agência: organização das demandas, prazos, boas práticas da área, ideias e textos` } : null;
}

const GUIA = `Como o CRM da Elevate funciona (use para ensinar a pessoa a usar a plataforma):
- Visão Geral: alertas, minhas demandas do dia, agenda do dia, metas e o time.
- Agenda: reuniões, gravações, entregas, posts e datas comemorativas; cria Google Meet quando a pessoa conecta a conta Google.
- Clientes: ficha completa de cada cliente (tarefas, agenda, relatórios, avaliações, onboarding, redes, pasta no Drive).
- Onboarding: modelos de formulário em etapas, link temporário para o cliente responder e checklists de entrada de clientes e funcionários.
- Agendar posts: calendário dos posts de todos os clientes. Redes conectadas: Instagram, Facebook e Meta Ads de cada cliente.
- Automações: comentário ou Direct com palavra-chave → conversa automática no Direct, com resultados e funil.
- Demandas do dia: o status segue a etapa do Kanban sozinho (A fazer = Não realizada; Em produção e Em alteração = Incompleta; Revisão interna em diante = Finalizada). O que não foi entregue volta sozinho no dia seguinte. Quem produz usa "Enviar para revisão interna" dentro da tarefa.
- Painel: metas da empresa e o status do dia do time todo.
- Kanban (Produção): etapas A fazer → Em produção → Revisão interna → Em alteração → Revisão do cliente → Agendamento → Concluído. Da Revisão interna em diante o responsável é a equipe de revisão (social media, gestão e admin); quem muda a etapa gera aviso com som e no celular para os envolvidos. Arraste os cards entre as etapas. Na Revisão interna, "Aprovar e enviar ao cliente" gera um link para o cliente aprovar ou pedir alteração. Em Agendamento, "Confirmar agendamento" e "Publicar agora" publicam no Instagram vinculado.
- Cada tarefa tem anexos, legenda, data e hora da postagem e comentários (inclusive os pedidos de alteração do cliente).
- Relatórios: relatório do Instagram, Facebook e tráfego pago de cada cliente por período, com PDF. "Enviar ao cliente" gera um link de 7 dias onde o cliente vê o relatório e avalia com estrelas.
- Satisfação: média das avaliações dos clientes e cada comentário.
- Ranking: quem envia todas as demandas do dia para a revisão no prazo ganha uma estrela automática; o administrador também dá estrelas por mérito, com motivo.
- Chat da equipe: mensagens, fotos e vídeos para o time.
- Saldos de anúncios: saldo das contas de anúncios de cada cliente e alerta de saldo baixo.
- Financeiro e Configurações: só o administrador. Nas Configurações o admin muda funções, acessos, menus e liga ou desliga recursos.
- Menu da conta (foto no canto superior direito): perfil, tema claro ou escuro e sair.
- Nova tarefa: botão vermelho "+".`;

function systemPrompt(agent: string, me: Obj, ctx: string, settings: Obj = {}, drive = false) {
  const a = agentOf(agent, settings) ?? AGENTS.admin;
  const hoje = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  return `Você é o Jeremias, o assistente de IA do CRM da Elevate, uma agência de marketing digital. Neste chat você atua como "${a.name}", especialista em ${a.focus}.
Você conversa com ${me.name} (${me.role}). Agora é ${hoje} (horário de Brasília).

Como responder:
- Português do Brasil, tom próximo e direto, como um colega experiente da agência.
- Respostas curtas e úteis. Use listas quando ajudar. Para textos pedidos (legendas, roteiros, mensagens), entregue o texto pronto para copiar.
- Ajude com o CRM e também com qualquer outro assunto de trabalho ou geral que a pessoa trouxer.
- Use os dados do CRM abaixo quando forem relevantes. Ao falar de números, cite o período e o cliente. Não invente dados: se algo não estiver nos dados, diga que não encontrou e sugira onde ver no CRM.
- Ao explicar métricas, diga o que o número significa, se está bom ou ruim comparado ao período anterior e uma ação prática.
- Você não executa ações no CRM (não cria nem altera tarefas); explique o passo a passo para a pessoa fazer.
${drive ? `- Você tem acesso de LEITURA ao Google Drive da agência pelas ferramentas drive_*. Quando o pedido envolver pastas, arquivos, entregas, materiais ou planilhas do Drive, use as ferramentas antes de responder (pode chamar várias seguidas: buscar a pasta, ver as métricas, abrir um arquivo). Cite nomes de pastas/arquivos e datas, e inclua o link quando ajudar. Você não cria, move nem apaga nada no Drive.
` : ''}
${GUIA}

Dados do CRM visíveis para ${me.name} (atualizados agora):
${ctx}`;
}

// ---------- contexto do CRM, só com o que a pessoa pode ver ----------
const brDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
function slim(v: any, depth = 0): any {
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'object' && 'reach' in (v[0] ?? {})) v = [...v].sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0)).slice(0, 5);
    return v.slice(0, 8).map((x: any) => slim(x, depth + 1));
  }
  if (v && typeof v === 'object') {
    const o: Obj = {};
    for (const [k, x] of Object.entries(v)) {
      if (['daily', 'thumb', 'permalink', 'picture', 'logo_url', 'id', 'errors', 'generated_at'].includes(k)) continue;
      o[k] = slim(x, depth + 1);
    }
    return o;
  }
  if (typeof v === 'string' && v.length > 280) return v.slice(0, 280) + '…';
  return v;
}

async function buildContext(me: Obj, settings: Obj, jwt = '') {
  const today = brDate();
  const out: string[] = [];
  const safe = async <T>(p: Promise<T>, f: T) => { try { return await p; } catch { return f; } };
  const [clients, people] = await Promise.all([
    safe(db('clients?select=id,name,notes,instagram,ig_username,ad_account_name&removed_at=is.null&active=eq.true&order=name'), []),
    safe(db('profiles?select=id,name,role&active=eq.true&removed_at=is.null&role=neq.pendente'), [])
  ]);
  const cname = (id: string) => clients.find((c: Obj) => c.id === id)?.name || 'sem cliente';
  const pname = (id: string) => people.find((p: Obj) => p.id === id)?.name || '—';
  out.push(`Equipe: ${people.map((p: Obj) => `${p.name} (${p.role})`).join('; ')}`);
  out.push(`Clientes: ${clients.map((c: Obj) => `${c.name}${c.ig_username || c.instagram ? ` (@${c.ig_username || c.instagram})` : ''}${c.notes ? ` — observações: ${String(c.notes).slice(0, 200)}` : ''}`).join(' | ') || 'nenhum'}`);

  // agenda: compromissos do CRM e do Google Agenda da agência (de ontem até 21 dias à frente), buscados em paralelo
  const from = new Date(Date.now() - 864e5).toISOString(), to = new Date(Date.now() + 21 * 864e5).toISOString();
  const evP = safe(db(`events?select=title,kind,starts_at,ends_at,all_day,client_id,location,meet_url,attendees,private,created_by&starts_at=gte.${from}&starts_at=lte.${to}&order=starts_at&limit=80`), []);
  const gP = jwt ? safe((async () => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try {
      const r = await fetch(`${URL_}/functions/v1/google-auth`, { method: 'POST', signal: ctl.signal, headers: { Authorization: `Bearer ${jwt}`, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list_events', from, to }) });
      return (await r.json())?.events ?? [];
    } finally { clearTimeout(t); }
  })(), [] as Obj[]) : Promise.resolve([] as Obj[]);
  const fmt = (iso: string, allDay: boolean) => allDay ? `${brDate(new Date(iso))} (dia todo)` : new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const mineP = safe(db(`tasks?select=title,client_id,stage,status,priority,task_date,due_date,post_format,post_at&assigned_to=eq.${me.id}&task_date=gte.${today}&order=task_date,priority&limit=40`), []);
  const [evs, gevs, mine] = await Promise.all([evP, gP, mineP]);
  const visible = evs.filter((e: Obj) => !e.private || e.created_by === me.id || (e.attendees || []).includes(me.id));
  const agenda = [
    ...visible.map((e: Obj) => ({ t: e.starts_at, line: `${fmt(e.starts_at, e.all_day)} · ${e.title} (${e.kind})${e.client_id ? ' · ' + cname(e.client_id) : ''}${(e.attendees || []).length ? ' · com ' + e.attendees.map(pname).join(', ') : ''}${e.location ? ' · ' + e.location : ''}${e.meet_url ? ' · Meet' : ''}` })),
    ...gevs.map((e: Obj) => ({ t: e.starts_at, line: `${fmt(e.starts_at, e.all_day)} · ${e.title} (Google Agenda${e.calendar ? ' · ' + e.calendar : ''})${e.location ? ' · ' + e.location : ''}${e.meet_url ? ' · Meet' : ''}` }))
  ].sort((a, b) => String(a.t).localeCompare(String(b.t)));
  out.push(`Agenda (compromissos de ontem até os próximos 21 dias, horário de Brasília; hoje é ${today}):\n${agenda.length ? agenda.map((a) => a.line).join('\n') : 'nenhum compromisso'}`);
  out.push(`Demandas de ${me.name} a partir de hoje (${today}): ${mine.length ? mine.map((t: Obj) => `[${t.task_date}] ${t.title} · ${cname(t.client_id)} · etapa ${t.stage} · status ${t.status} · prioridade ${t.priority} · prazo ${t.due_date}${t.post_at ? ` · postagem ${t.post_at}` : ''}`).join('\n') : 'nenhuma'}`);

  if (hasPerm(settings, 'manager', me.role) || hasPerm(settings, 'reviewer', me.role)) {
    const team = await safe(db(`tasks?select=title,client_id,stage,status,assigned_to,due_date&task_date=eq.${today}&order=due_date&limit=80`), []);
    out.push(`Demandas do time hoje: ${team.length ? team.map((t: Obj) => `${t.title} · ${cname(t.client_id)} · ${pname(t.assigned_to)} · ${t.stage}/${t.status} · prazo ${t.due_date}`).join('\n') : 'nenhuma'}`);
  }
  if (hasPerm(settings, 'reviewer', me.role)) {
    const reps = await safe(db('reports?select=client_id,kind,period_start,period_end,data&order=period_start.desc&limit=30'), []);
    const last = new Map<string, Obj>();
    for (const r of reps) if (!last.has(r.client_id)) last.set(r.client_id, r);
    out.push(`Último relatório de cada cliente (métricas resumidas; "prevTotals" é o período anterior):\n${[...last.values()].map((r) => `${cname(r.client_id)} (${r.period_start} a ${r.period_end}): ${JSON.stringify(slim(r.data))}`).join('\n').slice(0, 7000) || 'nenhum relatório gerado ainda'}`);
    const fb = await safe(db('report_feedback?select=client_id,stars,comment,updated_at&order=updated_at.desc&limit=10'), []);
    if (fb.length) out.push(`Avaliações recentes dos clientes: ${fb.map((f: Obj) => `${cname(f.client_id)}: ${f.stars}★ "${String(f.comment || '').slice(0, 160)}"`).join(' | ')}`);
  }
  if (hasPerm(settings, 'ads', me.role)) {
    const bal = await safe(db('ad_balances?select=client_id,kind,available,low,checked_at'), []);
    if (bal.length) out.push(`Saldos das contas de anúncios: ${bal.map((b: Obj) => `${cname(b.client_id)}: ${b.available == null ? 'saldo não lido' : `R$ ${b.available}`}${b.low ? ' (SALDO BAIXO)' : ''}`).join(' | ')}`);
  }
  return out.join('\n\n');
}

// ---------- ferramentas do Google Drive (somente leitura, pela função google-auth) ----------
const DRIVE_TOOLS = [{ functionDeclarations: [
  { name: 'drive_buscar', description: 'Busca arquivos e pastas no Google Drive da agência pelo nome ou pelo texto de dentro. Use para achar a pasta de um cliente ou um arquivo.',
    parameters: { type: 'OBJECT', properties: { texto: { type: 'STRING', description: 'palavras para buscar (ex.: nome do cliente, "roteiro", "relatório")' }, somente_pastas: { type: 'BOOLEAN' }, desde: { type: 'STRING', description: 'só alterados a partir desta data (AAAA-MM-DD)' } } } },
  { name: 'drive_listar', description: 'Lista o conteúdo direto de uma pasta (arquivos e subpastas, com tipo, data e tamanho). Sem pasta = raiz do Meu Drive.',
    parameters: { type: 'OBJECT', properties: { pasta_id: { type: 'STRING' }, pasta_nome: { type: 'STRING', description: 'nome da pasta, se não souber o id' } } } },
  { name: 'drive_metricas', description: 'Resumo de uma pasta com todas as subpastas: quantidade de arquivos por tipo, tamanho, o que foi alterado nos últimos 7 e 30 dias, totais por subpasta e os arquivos mais recentes.',
    parameters: { type: 'OBJECT', properties: { pasta_id: { type: 'STRING' }, pasta_nome: { type: 'STRING' } } } },
  { name: 'drive_ler', description: 'Lê o conteúdo de um arquivo de texto: documento Google, planilha Google (primeira aba em CSV), apresentação Google, CSV ou TXT.',
    parameters: { type: 'OBJECT', properties: { arquivo_id: { type: 'STRING' } }, required: ['arquivo_id'] } }
] }];
async function runDrive(jwt: string, name: string, args: Obj) {
  const op = { drive_buscar: 'buscar', drive_listar: 'listar', drive_metricas: 'metricas', drive_ler: 'ler' }[name];
  if (!op) return { erro: 'ferramenta desconhecida' };
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`${URL_}/functions/v1/google-auth`, { method: 'POST', signal: ctl.signal, headers: { Authorization: `Bearer ${jwt}`, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'drive', op, ...args }) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? d : { erro: d.error || `erro ${r.status}` };
  } catch (e) { return { erro: (e as Error).name === 'AbortError' ? 'o Drive demorou demais para responder' : (e as Error).message }; } finally { clearTimeout(t); }
}

// ---------- Gemini ----------
async function gemini(system: string, history: Obj[], tools?: { decl: Obj[]; run: (name: string, args: Obj) => Promise<Obj> }) {
  const base = {
    systemInstruction: { parts: [{ text: system }] },
    // junta mensagens seguidas do mesmo lado (ex.: pergunta que ficou sem resposta por erro)
    contents: history.reduce((acc: Obj[], m) => { const last = acc[acc.length - 1]; if (last && last.role === m.role) { last.parts[0].text += `\n\n${m.content}`; if (m.parts?.length) last.parts.push(...m.parts); } else acc.push({ role: m.role, parts: [{ text: m.content }, ...(m.parts || [])] }); return acc; }, [])
  };
  const call = async (model: string, thinking: boolean, contents: Obj[] = base.contents) => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI },
        body: JSON.stringify({ ...base, contents, ...(tools ? { tools: tools.decl } : {}), generationConfig: { temperature: 0.7, maxOutputTokens: 2048, ...(thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}) } })
      });
      return { r, d: await r.json().catch(() => ({})) };
    } catch { return { r: { ok: false, status: 504 } as Response, d: { error: { message: 'demorou mais de 20s' } } as Obj }; } finally { clearTimeout(timer); }
  };
  const errs: string[] = [];
  for (const model of GEMINI ? await geminiModels() : []) {
    let thinking = true;
    let { r, d } = await call(model, thinking);
    if (!r.ok && r.status === 400 && !/API key/i.test(d.error?.message || '')) { thinking = false; ({ r, d } = await call(model, thinking)); } // alguns modelos não aceitam a opção de "pensar"
    // ferramentas: o modelo pede (ex.: ler o Drive), a função executa e devolve o resultado, até 6 rodadas
    let contents = base.contents;
    for (let step = 0; r.ok && tools && step < 6; step++) {
      const cont = d.candidates?.[0]?.content;
      const calls = (cont?.parts ?? []).filter((p: Obj) => p.functionCall);
      if (!calls.length) break;
      const results = await Promise.all(calls.map(async (p: Obj) => ({ functionResponse: { name: p.functionCall.name, response: { resultado: await tools.run(p.functionCall.name, p.functionCall.args || {}) } } })));
      contents = [...contents, cont, { role: 'user', parts: results }];
      ({ r, d } = await call(model, thinking, contents));
    }
    if (r.ok) {
      const text = (d.candidates?.[0]?.content?.parts ?? []).filter((p: Obj) => !p.thought).map((p: Obj) => p.text ?? '').join('').trim();
      if (text) return text;
      if (d.candidates?.[0]?.finishReason === 'SAFETY') throw new Error('A resposta foi bloqueada pelo filtro de segurança do Gemini. Tente reformular.');
      errs.push(`${model}: resposta vazia`); continue;
    }
    const msg = String(d.error?.message || '').split('\n')[0].slice(0, 160);
    if (r.status === 400 && /API key/i.test(msg)) throw new Error('A chave do Gemini (GEMINI_API_KEY) é inválida. Gere outra em aistudio.google.com.');
    errs.push(`${model}: ${r.status}${msg ? ' ' + msg : ''}`);
    if (r.status === 404) modelCache = null;
  }
  // reserva gratuita: Groq (só texto), se a chave estiver configurada
  if (GROQ) {
    try { return await groq(system, history); } catch (e) { errs.push(`groq: ${(e as Error).message}`); }
  }
  console.error('Gemini falhou', errs);
  const quota = errs.some((e) => / 429/.test(e));
  throw new Error(`${quota ? 'O limite gratuito do Gemini acabou por agora.' : 'O Gemini não respondeu.'}${GROQ ? '' : ' Dica: configure a chave grátis do Groq (GROQ_API_KEY) como reserva.'} Detalhes: ${errs.join(' | ')}`);
}

let groqModel = '';
async function groqPick() {
  if (groqModel) return groqModel;
  const env = Deno.env.get('GROQ_MODEL'); if (env) return (groqModel = env);
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${GROQ}` } });
  const d = await r.json().catch(() => ({}));
  const ids: string[] = (d.data || []).filter((m: Obj) => m.active !== false).map((m: Obj) => String(m.id)).filter((id: string) => !/whisper|tts|guard|embed|compound|vision|distil/i.test(id));
  const pref = [/gpt-oss-120b/, /llama-4-maverick/, /llama-?3\.3-70b/, /qwen/, /llama-4-scout/, /gpt-oss-20b/, /llama/];
  for (const re of pref) { const f = ids.find((id) => re.test(id)); if (f) return (groqModel = f); }
  if (ids[0]) return (groqModel = ids[0]);
  throw new Error('nenhum modelo de texto disponível na conta do Groq');
}
async function groq(system: string, history: Obj[]) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GROQ}` },
      body: JSON.stringify({
        model: await groqPick(), temperature: 0.7, max_tokens: 2048,
        messages: [{ role: 'system', content: system.slice(0, 24000) }, ...history.slice(-12).map((m) => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.parts?.length ? `${m.content}\n\n(Obs.: há anexo de imagem/vídeo que este modelo de reserva não consegue ver.)` : m.content }))]
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status === 404) groqModel = ''; throw new Error(`${r.status} ${String(d.error?.message || '').slice(0, 120)}`); }
    const text = String(d.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new Error('resposta vazia');
    return text;
  } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!GEMINI && !GROQ) return json({ error: 'A chave do Gemini ainda não foi salva. No Supabase: Edge Functions → Secrets → GEMINI_API_KEY.' }, 500);
    const me = await caller(req);
    if (!me) return json({ error: 'Entre no CRM para usar o Jeremias IA.' }, 401);
    const [st] = await db('app_settings?select=data&id=eq.1').catch(() => [{}]);
    const settings = st?.data ?? {};
    if (settings?.features?.ia_jeremias === false) return json({ error: 'O Jeremias IA está desligado nas Configurações.' }, 403);

    const { chat_id, agent: askedAgent, message, attachments } = await req.json().catch(() => ({}));
    const files: Obj[] = (Array.isArray(attachments) ? attachments : []).filter((a: Obj) => a?.url && /^(image|video)\//.test(a.mime || '') && String(a.url).startsWith(`${URL_}/storage/v1/object/public/anexos/ia/`)).slice(0, 4);
    const text = String(message ?? '').trim().slice(0, 6000) || (files.length ? 'Analise o anexo.' : '');
    if (!text) return json({ error: 'Escreva uma mensagem.' }, 400);

    const since = new Date(Date.now() - 86400e3).toISOString();
    const used = await db(`ai_messages?select=id,ai_chats!inner(user_id)&ai_chats.user_id=eq.${me.id}&role=eq.user&created_at=gte.${since}`).catch(() => []);
    if (used.length >= DAILY_LIMIT) return json({ error: `Você chegou ao limite de ${DAILY_LIMIT} mensagens nas últimas 24 horas. Isso mantém o Jeremias no plano gratuito.` }, 429);

    let chat: Obj;
    if (chat_id) {
      [chat] = await db(`ai_chats?id=eq.${encodeURIComponent(chat_id)}&user_id=eq.${me.id}&select=*`);
      if (!chat) return json({ error: 'Conversa não encontrada.' }, 404);
    } else {
      const agent = agentOf(askedAgent, settings) ? askedAgent : (agentOf(me.role, settings) ? me.role : 'admin');
      if (!canUseAgent(me.role, agent)) return json({ error: 'Esse agente é de outra função.' }, 403);
      chat = await insert('ai_chats', { user_id: me.id, agent, title: text.replace(/\s+/g, ' ').slice(0, 60) });
    }
    const ctxP = buildContext(me, settings, (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''));
    const past: Obj[] = await db(`ai_messages?chat_id=eq.${chat.id}&select=role,content&order=created_at.desc&limit=20`);
    await insert('ai_messages', { chat_id: chat.id, role: 'user', content: text, attachments: files.map((f) => ({ url: f.url, mime: f.mime, name: String(f.name || '').slice(0, 120) })) });
    // anexos vão para o Gemini como dados (imagem e vídeo de até ~18 MB no total)
    const parts: Obj[] = [];
    let total = 0;
    for (const f of files) {
      try {
        const r = await fetch(f.url); if (!r.ok) continue;
        const buf = new Uint8Array(await r.arrayBuffer());
        total += buf.length; if (total > 18 * 1024 * 1024) { parts.push({ text: `(o anexo ${f.name || ''} é grande demais para analisar)` }); continue; }
        let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        parts.push({ inline_data: { mime_type: f.mime, data: btoa(bin) } });
      } catch { /* ignora o anexo que falhou */ }
    }
    const history = [...past.reverse().map((m) => ({ ...m, content: m.content })), { role: 'user', content: text, parts }];
    const ctx = await ctxP;
    // Drive da agência: só para quem é da gestão ou da equipe de revisão
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const driveOk = (hasPerm(settings, 'manager', me.role) || hasPerm(settings, 'reviewer', me.role)) &&
      /drive\.readonly/.test(((await db('google_agency?id=eq.1&select=scope').catch(() => []))[0]?.scope) || '');
    const reply = await gemini(systemPrompt(chat.agent, me, ctx, settings, driveOk), history, driveOk ? { decl: DRIVE_TOOLS, run: (n, a) => runDrive(jwt, n, a) } : undefined);
    await insert('ai_messages', { chat_id: chat.id, role: 'model', content: reply.slice(0, 20000) });
    await db(`ai_chats?id=eq.${chat.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: new Date().toISOString() }) });
    return json({ chat_id: chat.id, title: chat.title, agent: chat.agent, reply });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

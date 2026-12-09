import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const todayBR = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export const addDays = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const ok = ({ data, error }) => {
  if (error) throw new Error(traduz(error.message));
  return data;
};

function traduz(msg = '') {
  if (/Invalid login/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/already registered/i.test(msg)) return 'Este e-mail já está cadastrado.';
  if (/Password should be/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/Email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado.';
  if (/Sem permiss|permission denied|row-level security/i.test(msg)) return 'Você não tem permissão para isso.';
  if (/Bucket not found/i.test(msg)) return 'Armazenamento de arquivos não configurado. Rode o schema.sql de novo.';
  return msg;
}

const safeName = (n) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);

// Reduz a foto de perfil para 400×400 (corte central) antes de enviar
export async function squareImage(file, size = 400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas'); c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86));
  } finally { URL.revokeObjectURL(url); }
}

// Cor predominante de uma imagem (ignora quase branco/preto e prefere cores vivas)
export async function dominantColor(src) {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 40, 40);
    const d = g.getImageData(0, 0, 40, 40).data;
    const buckets = {};
    for (let i = 0; i < d.length; i += 4) {
      const [r, gg, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
      if (a < 128) continue;
      const max = Math.max(r, gg, b), min = Math.min(r, gg, b);
      const sat = max ? (max - min) / max : 0;
      if (max > 235 && sat < 0.12) continue; // quase branco
      if (max < 28) continue; // quase preto
      const k = `${r >> 4},${gg >> 4},${b >> 4}`;
      const w = 1 + sat * 3;
      const e = (buckets[k] ||= { n: 0, r: 0, g: 0, b: 0 });
      e.n += w; e.r += r * w; e.g += gg * w; e.b += b * w;
    }
    const best = Object.values(buckets).sort((a, b) => b.n - a.n)[0];
    if (!best) return null;
    const hex = (v) => Math.round(v / best.n).toString(16).padStart(2, '0');
    return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
  } catch { return null; } finally { if (typeof src !== 'string') URL.revokeObjectURL(url); }
}

// PNG/WebP viram JPG de alta qualidade (o Instagram só publica JPG); fundo transparente vira branco
export async function toJpegIfNeeded(file) {
  if (!/^image\/(png|webp)$/i.test(file.type)) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95));
    return new File([blob], file.name.replace(/\.(png|webp)$/i, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}

// ---------------------------------------------------------------------
// Supabase (produção)
// ---------------------------------------------------------------------
function supabaseApi() {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  // envio de arquivos: até 6 MB vai direto; acima disso vai em partes (aguenta vídeos grandes e internet instável)
  const MAX_UPLOAD = 150 * 1024 * 1024;
  const loadTus = () => window.tus ? Promise.resolve() : new Promise((ok2, fail) => {
    const sc = document.createElement('script'); sc.src = 'js/vendor/tus.min.js'; sc.onload = ok2; sc.onerror = () => fail(new Error('Não foi possível carregar o envio de arquivos grandes.')); document.head.appendChild(sc);
  });
  async function upAnexo(path, file, onProgress) {
    if (file.size > MAX_UPLOAD) throw new Error(`${file.name} passa de 150 MB.`);
    if (file.size <= 6 * 1024 * 1024) { ok(await sb.storage.from('anexos').upload(path, file, { contentType: file.type || undefined })); onProgress && onProgress(1); return; }
    await loadTus();
    const token = (await sb.auth.getSession()).data.session?.access_token;
    await new Promise((resolve, reject) => {
      const up = new window.tus.Upload(file, {
        endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
        retryDelays: [0, 2000, 5000, 10000, 20000],
        headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_KEY, 'x-upsert': 'false' },
        uploadDataDuringCreation: true, removeFingerprintOnSuccess: true, chunkSize: 6 * 1024 * 1024,
        metadata: { bucketName: 'anexos', objectName: path, contentType: file.type || 'application/octet-stream', cacheControl: '3600' },
        onError: (e) => {
          const m = String(e?.originalResponse?.getBody?.() || e.message || e);
          reject(new Error(/exceeded|too large|413|maximum allowed size/i.test(m) ? `${file.name} é maior que o limite do Supabase. Aumente o limite de tamanho no Storage (ver instruções).` : `Falha ao enviar ${file.name}: ${m.slice(0, 160)}`));
        },
        onProgress: (sent, total) => onProgress && onProgress(sent / total),
        onSuccess: resolve
      });
      up.findPreviousUploads().then((prev) => { if (prev.length) up.resumeFromPreviousUpload(prev[0]); up.start(); });
    });
  }
  let uid = null;
  const getUid = async () => uid || (uid = (await sb.auth.getUser()).data.user?.id);
  return {
    demo: false,
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { sb.auth.onAuthStateChange((e, s) => { uid = s?.user?.id || null; cb(s, e); }); },
    async resetPassword(email) {
      const back = `${location.origin}${location.pathname}?reset=1`;
      ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: back }));
    },
    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw new Error(/same|different/i.test(error.message) ? 'A nova senha precisa ser diferente da atual.' : /weak|short|least/i.test(error.message) ? 'Senha fraca: use pelo menos 8 caracteres, com letras e números.' : error.message);
    },
    async checkPassword(password) {
      const email = (await sb.auth.getUser()).data.user?.email;
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error('A senha atual não confere.');
    },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); uid = null; },
    async signOut() { await sb.auth.signOut(); },
    async me() { return ok(await sb.from('profiles').select('*').eq('id', await getUid()).single()); },
    async rollover() { await sb.rpc('daily_rollover'); },
    async profiles() { return ok(await sb.from('profiles').select('*').neq('role', 'pendente').eq('active', true).order('name')); },
    async allProfiles() { return ok(await sb.from('profiles').select('*').is('removed_at', null).order('name')); },
    async tasks({ date, from, to, userId }) {
      let q = sb.from('tasks').select('*').order('created_at');
      if (date) q = q.eq('task_date', date);
      if (from) q = q.gte('task_date', from);
      if (to) q = q.lte('task_date', to);
      if (userId) q = q.eq('assigned_to', userId);
      return ok(await q);
    },
    async pipeline() { return ok(await sb.from('pipeline').select('*').order('stage_at', { ascending: false }).limit(1000)); },
    async createTask(t) { return ok(await sb.from('tasks').insert(t).select().single()); },
    async reorderBoard(roots) { ok(await sb.rpc('reorder_board', { p_roots: roots })); },
    async duplicateTask(t) {
      // nova tarefa com os mesmos dados, checklist (desmarcado) e anexos; começa em "A fazer", hoje
      const copy = ok(await sb.from('tasks').insert({
        title: `${t.title} (cópia)`.slice(0, 200), description: t.description || '', priority: t.priority, task_date: todayBR(),
        due_date: t.due_date && t.due_date >= todayBR() ? t.due_date : todayBR(), assigned_to: t.assigned_to, client_id: t.client_id,
        post_format: t.post_format || null, caption: t.caption || '', created_by: await getUid()
      }).select().single());
      const from = t.root_id || t.id, to = copy.root_id || copy.id;
      const [checks, atts] = await Promise.all([this.checklist(from).catch(() => []), this.attachments(from).catch(() => [])]);
      if (checks.length) await sb.from('task_checklist').insert(checks.map((c) => ({ root_id: to, text: c.text, position: c.position })));
      if (atts.length) await sb.from('task_attachments').insert(atts.map((a) => ({ root_id: to, kind: a.kind, url: a.url, path: a.path, name: a.name })));
      return copy;
    },
    async updateTask(id, patch) { return ok(await sb.from('tasks').update(patch).eq('id', id).select().single()); },
    async deleteTask(id) { ok(await sb.rpc('delete_task', { p_id: id })); },
    async comments(rootId) { return ok(await sb.from('task_comments').select('*').eq('root_id', rootId).order('created_at')); },
    async addComment(rootId, body, authorName) { return ok(await sb.from('task_comments').insert({ root_id: rootId, body, author_name: authorName || '' }).select().single()); },
    async deleteComment(id) { ok(await sb.from('task_comments').delete().eq('id', id)); },
    subscribeTasks(cb) {
      const ch = sb.channel('tarefas-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => cb('tasks'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'task_comments' }, (p) => cb('comments', p.new?.root_id || p.old?.root_id))
        .subscribe();
      return () => sb.removeChannel(ch);
    },
    // avisos de tarefa que mudou de etapa (só os meus)
    subscribeNotices(uid, cb) {
      const ch = sb.channel('avisos-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'task_notifications', filter: `user_id=eq.${uid}` }, (p) => cb(p.new))
        .subscribe();
      return () => sb.removeChannel(ch);
    },
    async taskById(id) { return ok(await sb.from('tasks').select('*').eq('id', id).maybeSingle()); },
    async stageLog(rootId) { return ok(await sb.from('task_stage_log').select('*').eq('root_id', rootId).order('created_at')); },
    async unreadComments() { const r = ok(await sb.rpc('unread_comments')) || []; return Object.fromEntries(r.map((x) => [x.root_id, x.n])); },
    async markCommentsRead(rootId) { ok(await sb.rpc('mark_comments_read', { p_root: rootId })); },
    async review(id, action, note = '', stage = null) { ok(await sb.rpc('review_task', { p_id: id, p_action: action, p_note: note, p_stage: stage })); },
    async startTask(id, start = true) { ok(await sb.rpc('start_task', { p_id: id, p_start: start })); },
    async updateProfile(id, patch) { return ok(await sb.from('profiles').update(patch).eq('id', id).select().single()); },
    async automations() { return ok(await sb.from('automations').select('*').order('updated_at', { ascending: false })); },
    async saveAutomation(a) {
      const row = { client_id: a.client_id, name: a.name, active: !!a.active, trigger: a.trigger, flow: a.flow, updated_at: new Date().toISOString() };
      return a.id ? ok(await sb.from('automations').update(row).eq('id', a.id).select().single()) : ok(await sb.from('automations').insert(row).select().single());
    },
    async deleteAutomation(id) { ok(await sb.from('automations').delete().eq('id', id)); },
    async automationRuns(id) { return ok(await sb.from('automation_runs').select('*').eq('automation_id', id).order('started_at', { ascending: false }).limit(1000)); },
    async automationEvents(id, since) { return ok(await sb.from('automation_events').select('kind,detail,created_at,run_id').eq('automation_id', id).gte('created_at', since).order('created_at').limit(10000)); },
    async markSale(run, sold, value) {
      const r = ok(await sb.from('automation_runs').update({ sold, sale_value: sold ? value : null }).eq('id', run.id).select().single());
      if (sold) await sb.from('automation_events').insert({ automation_id: run.automation_id, run_id: run.id, kind: 'venda', detail: String(value || '') });
      return r;
    },
    async igMedia(clientId, after) {
      const { data, error } = await sb.functions.invoke('ig-webhook', { body: { action: 'media', client_id: clientId, after } });
      if (error) { let msg = error.message; try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ } if (/Failed to send|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "ig-webhook" ainda não foi publicada no Supabase.'; throw new Error(msg); }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async igSubscribe(clientId) {
      const { data, error } = await sb.functions.invoke('ig-webhook', { body: { action: 'subscribe', client_id: clientId } });
      if (error) { let msg = error.message; try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ } if (/Failed to send|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "ig-webhook" ainda não foi publicada no Supabase.'; throw new Error(msg); }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async caStatus() { const r = await sb.rpc('contaazul_status'); return r.error ? { connected: false, error: r.error.message } : r.data; },
    async contaazul(body) {
      const { data, error } = await sb.functions.invoke('contaazul', { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ }
        if (/Failed to send|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "contaazul" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async googleStatus() { const r = await sb.rpc('google_status'); return r.error ? { connected: false, error: r.error.message } : r.data; },
    async google(body) {
      const { data, error } = await sb.functions.invoke('google-auth', { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ }
        if (/Failed to send|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "google-auth" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async onbTemplates() { return ok(await sb.from('onboarding_templates').select('*').order('updated_at', { ascending: false })); },
    async saveOnbTemplate(t) {
      const row = { name: t.name, kind: t.kind || 'onboarding', description: t.description || '', steps: t.steps, consent_text: t.consent_text || '', updated_at: new Date().toISOString() };
      return t.id ? ok(await sb.from('onboarding_templates').update(row).eq('id', t.id).select().single()) : ok(await sb.from('onboarding_templates').insert(row).select().single());
    },
    async deleteOnbTemplate(id) { ok(await sb.from('onboarding_templates').delete().eq('id', id)); },
    async onbForms() { return ok(await sb.from('onboarding_forms').select('*').order('created_at', { ascending: false }).limit(300)); },
    async newOnbForm(templateId, clientId, days) { return ok(await sb.rpc('new_onboarding_form', { p_template: templateId, p_client: clientId, p_days: days })); },
    async deleteOnbForm(id) { ok(await sb.from('onboarding_forms').delete().eq('id', id)); },
    async renewOnbForm(id, days) { return ok(await sb.rpc('renew_onboarding_form', { p_id: id, p_days: days })); },
    async onbChecklists(kind) { return ok(await sb.from('onboarding_checklists').select('*').eq('kind', kind)); },
    async saveOnbChecklist(row) {
      const r = { kind: row.kind, client_id: row.client_id || null, profile_id: row.profile_id || null, items: row.items, updated_at: new Date().toISOString() };
      return row.id ? ok(await sb.from('onboarding_checklists').update(r).eq('id', row.id).select().single()) : ok(await sb.from('onboarding_checklists').insert(r).select().single());
    },
    async checklist(rootId) { return ok(await sb.from('task_checklist').select('*').eq('root_id', rootId).order('position').order('created_at')); },
    async addCheck(rootId, text, position) { return ok(await sb.from('task_checklist').insert({ root_id: rootId, text, position }).select().single()); },
    async setCheck(id, done) { return ok(await sb.from('task_checklist').update({ done, done_by: done ? await getUid() : null }).eq('id', id).select().single()); },
    async deleteCheck(id) { ok(await sb.from('task_checklist').delete().eq('id', id)); },
    async starAwards(from, to) {
      let q = sb.from('star_awards').select('*').order('created_at', { ascending: false }).limit(5000);
      if (from) q = q.gte('created_at', new Date(`${from}T00:00:00-03:00`).toISOString());
      if (to) q = q.lt('created_at', new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 864e5).toISOString());
      return ok(await q);
    },
    async giveStars(userId, stars, reason = '') { ok(await sb.rpc('give_stars', { p_user: userId, p_stars: stars, p_reason: reason })); },
    async sendToReview(id) { ok(await sb.rpc('send_to_review', { p_id: id })); },
    async events(from, to) { return ok(await sb.from('events').select('*').gte('starts_at', from).lt('starts_at', to).order('starts_at')); },
    async saveEvent(e) {
      const row = { ...e }; delete row.id;
      return e.id ? ok(await sb.from('events').update(row).eq('id', e.id).select().single()) : ok(await sb.from('events').insert(row).select().single());
    },
    async deleteEvent(id) { ok(await sb.from('events').delete().eq('id', id)); },
    async aiChats() { return ok(await sb.from('ai_chats').select('*').order('updated_at', { ascending: false }).limit(60)); },
    async aiMessages(chatId) { return ok(await sb.from('ai_messages').select('*').eq('chat_id', chatId).order('created_at')); },
    async aiDeleteChat(id) { ok(await sb.from('ai_chats').delete().eq('id', id)); },
    async aiUpload(file) {
      const f = file.type.startsWith('image/') ? await toJpegIfNeeded(file) : file;
      const path = `ia/${await getUid()}/${Date.now()}-${safeName(f.name || 'arquivo')}`;
      await upAnexo(path, f);
      return { url: sb.storage.from('anexos').getPublicUrl(path).data.publicUrl, mime: f.type, name: f.name };
    },
    async aiSend(body) {
      const { data, error } = await sb.functions.invoke('jeremias-ia', { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* resposta sem JSON */ }
        if (/Failed to send|NetworkError|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "jeremias-ia" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async settings() { const r = await sb.from('app_settings').select('data').eq('id', 1).maybeSingle(); return r.error ? {} : (r.data?.data || {}); },
    async saveSettings(data) { return ok(await sb.rpc('save_settings', { p_data: data })); },
    async uploadCompanyLogo(file) {
      const f = await toJpegIfNeeded(file);
      const path = `empresa/logo-${Date.now()}-${safeName(f.name || 'logo')}`;
      ok(await sb.storage.from('anexos').upload(path, f, { contentType: f.type || undefined }));
      return sb.storage.from('anexos').getPublicUrl(path).data.publicUrl;
    },
    async uploadPhoto(file) {
      const id = await getUid();
      const blob = await squareImage(file);
      const path = `${id}/${Date.now()}.jpg`;
      ok(await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' }));
      const url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      return ok(await sb.from('profiles').update({ photo_url: url }).eq('id', id).select().single());
    },
    async removePhoto() { return ok(await sb.from('profiles').update({ photo_url: null }).eq('id', await getUid()).select().single()); },
    async team(body) {
      const { data, error } = await sb.functions.invoke('equipe', { body });
      if (error) {
        let msg = error.message; try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ }
        if (/Failed to send|FunctionsFetchError|not found|404/i.test(msg)) throw Object.assign(new Error('A função "equipe" ainda não foi publicada no Supabase.'), { missing: true });
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async resendConfirmation(email) { ok(await sb.auth.resend({ type: 'signup', email })); },
    async createMember({ name, email, password, role }) {
      // primeiro pela função "equipe" (cria já confirmado, sem depender do e-mail); se ela não existir, usa o cadastro antigo
      try { return await this.team({ action: 'create', name, email, password, role }); } catch (e) { if (!e.missing) throw e; }
      // cliente separado, para não trocar a sessão de quem está cadastrando
      const tmp = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, storageKey: 'tmp-signup' }
      });
      const data = ok(await tmp.auth.signUp({ email, password, options: { data: { name } } }));
      if (!data.user) throw new Error('Não foi possível criar o usuário.');
      // e-mail que já tinha conta: o Supabase devolve um usuário "falso" e nada é criado
      if (Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new Error('Esse e-mail já tem uma conta (talvez de uma tentativa anterior ou de alguém removido). Publique a função "equipe" no Supabase e cadastre de novo: ela reaproveita a conta e libera o acesso.');
      ok(await sb.rpc('set_member', { p_id: data.user.id, p_name: name, p_role: role }));
    },
    async setMember(id, name, role) { ok(await sb.rpc('set_member', { p_id: id, p_name: name, p_role: role })); },
    async clients() { return ok(await sb.from('clients').select('*').is('removed_at', null).order('name')); },
    async createClient(name) { return ok(await sb.from('clients').insert({ name }).select().single()); },
    async updateClient(id, patch) { return ok(await sb.from('clients').update(patch).eq('id', id).select().single()); },
    async attachments(rootId) { return ok(await sb.from('task_attachments').select('*').eq('root_id', rootId).order('created_at')); },
    async addLink(rootId, url, name) { return ok(await sb.from('task_attachments').insert({ root_id: rootId, kind: 'link', url, name: name || url }).select().single()); },
    async addFile(rootId, original, onProgress) {
      const file = await toJpegIfNeeded(original);
      const path = `${rootId}/${Date.now()}-${safeName(file.name)}`;
      await upAnexo(path, file, onProgress);
      return ok(await sb.from('task_attachments').insert({ root_id: rootId, kind: 'file', path, name: file.name }).select().single());
    },
    async fileUrl(path) { return sb.storage.from('anexos').getPublicUrl(path).data.publicUrl; },
    async uploadClientLogo(clientId, file) {
      const blob = await squareImage(file, 300);
      const path = `logos/${clientId}-${Date.now()}.jpg`;
      ok(await sb.storage.from('anexos').upload(path, blob, { contentType: 'image/jpeg' }));
      const url = sb.storage.from('anexos').getPublicUrl(path).data.publicUrl;
      const color = await dominantColor(blob);
      return ok(await sb.from('clients').update({ logo_url: url, ...(color ? { color } : {}) }).eq('id', clientId).select().single());
    },
    async approvalLink(rootId) {
      const d = ok(await sb.from('approval_links').select('*').eq('root_id', rootId).order('created_at', { ascending: false }).limit(1));
      return d[0] || null;
    },
    async newApprovalLink(taskId) { return ok(await sb.rpc('new_approval_link', { p_task: taskId })); },
    // ---- clientes / equipe ----
    async removeClient(id) { ok(await sb.from('clients').update({ removed_at: new Date().toISOString(), active: false }).eq('id', id)); },
    async removeMember(id) { ok(await sb.rpc('remove_member', { p_id: id })); },
    async plans() { return ok(await sb.from('client_plans').select('*')); },
    async savePlan(clientId, plan) { return ok(await sb.from('client_plans').upsert({ client_id: clientId, ...plan, updated_at: new Date().toISOString() }).select().single()); },
    // ---- saldos de anúncios ----
    async adBalances() { return ok(await sb.from('ad_balances').select('*')); },
    async adHistory(clientId) { return ok(await sb.from('ad_balance_history').select('*').eq('client_id', clientId).order('checked_at', { ascending: false }).limit(72)); },
    async refreshBalances() {
      const { data, error } = await sb.functions.invoke('ads-balance', { body: { origem: 'crm' } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* */ }
        if (/Failed to send|not found|404/i.test(msg)) msg = 'A função "ads-balance" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      return data;
    },
    async setThreshold(clientId, value) { ok(await sb.rpc('set_ad_threshold', { p_client: clientId, p_value: value })); },
    // ---- financeiro (admin) ----
    async financeSync() { return ok(await sb.rpc('finance_sync')); },
    async entries(from, to) {
      return ok(await sb.from('finance_entries').select('*')
        .or(`and(due_date.gte.${from},due_date.lte.${to}),and(paid_at.gte.${from},paid_at.lte.${to})`)
        .order('due_date', { ascending: false }).limit(2000));
    },
    async addEntry(e) { return ok(await sb.from('finance_entries').insert(e).select().single()); },
    async updateEntry(id, patch) { return ok(await sb.from('finance_entries').update(patch).eq('id', id).select().single()); },
    async deleteEntry(id) { ok(await sb.from('finance_entries').delete().eq('id', id)); },
    // ---- metas ----
    async goals() { return ok(await sb.from('goals').select('*').order('end_date', { ascending: false })); },
    async saveGoal(g) { return ok(await sb.from('goals').upsert(g).select().single()); },
    async deleteGoal(id) { ok(await sb.from('goals').delete().eq('id', id)); },
    async goalsProgress() { return ok(await sb.rpc('goals_progress')) || []; },
    async confirmSchedule(id, postAt, caption, format) { ok(await sb.rpc('confirm_schedule', { p_id: id, p_post_at: postAt, p_caption: caption, p_format: format || '' })); },
    async unconfirmSchedule(id) { ok(await sb.rpc('unconfirm_schedule', { p_id: id })); },
    async reports(clientId) {
      return ok(await sb.from('reports').select('id,client_id,kind,period_start,period_end,created_at').eq('client_id', clientId).order('period_start', { ascending: false }).limit(60));
    },
    async lastReports() { return ok(await sb.from('reports').select('client_id,period_start,period_end,created_at').order('created_at', { ascending: false }).limit(300)); },
    async report(id) { return ok(await sb.from('reports').select('*').eq('id', id).single()); },
    async deleteReport(id) { ok(await sb.from('reports').delete().eq('id', id)); },
    async reportLink(reportId) { return (ok(await sb.from('report_links').select('*').eq('report_id', reportId).order('created_at', { ascending: false }).limit(1)))[0] || null; },
    async newReportLink(reportId) { return ok(await sb.rpc('new_report_link', { p_report: reportId })); },
    async feedbacks() { return ok(await sb.from('report_feedback').select('*, reports(id, period_start, period_end, kind)').order('updated_at', { ascending: false }).limit(500)); },
    async generateReport(clientId, since, until, kind = 'personalizado') {
      const { data, error } = await sb.functions.invoke('meta-report', { body: { client_id: clientId, since, until, kind } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* */ }
        if (/Failed to send|not found|404/i.test(msg)) msg = 'A função "meta-report" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      return data.report;
    },
    async igAccounts() {
      const { data, error } = await sb.functions.invoke('ig-accounts', { body: {} });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* */ }
        if (/Failed to send|not found|404/i.test(msg)) msg = 'A função "ig-accounts" ainda não foi publicada no Supabase.';
        throw new Error(msg);
      }
      return { accounts: data.accounts || [], adaccounts: data.adaccounts || [], adsError: data.ads_error || '', oldVersion: !('adaccounts' in data) };
    },
    async publishNow(id) {
      ok(await sb.rpc('publish_now', { p_id: id }));
      const { data, error } = await sb.functions.invoke('ig-publish', { body: { origem: 'crm' } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* */ }
        throw new Error(msg);
      }
      return data;
    },
    async deleteAttachment(id) { ok(await sb.from('task_attachments').delete().eq('id', id)); },
    async pulse(answer) { ok(await sb.from('pulses').insert({ answer })); },
    async savePushSub(x) { ok(await sb.from('push_subscriptions').upsert({ ...x, user_id: (await sb.auth.getUser()).data.user.id }, { onConflict: 'endpoint' })); },
    async deletePushSub(endpoint) { ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
    async pushTest() {
      const { data, error } = await sb.functions.invoke('jeremias-push', { body: { action: 'test' } });
      if (error) { let msg = error.message; try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ } if (/Failed to send|FunctionsFetchError|not found/i.test(msg)) msg = 'A função "jeremias-push" ainda não foi publicada no Supabase.'; throw new Error(msg); }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    async pulses(sinceIso) { return ok(await sb.from('pulses').select('*').gte('created_at', sinceIso).order('created_at')); },
    async messages() {
      const d = ok(await sb.from('messages').select('*').order('created_at', { ascending: false }).limit(150));
      return d.reverse();
    },
    async sendMessage(body, file) {
      let media_path = null, media_kind = null;
      if (file) {
        const f = file.type.startsWith('image/') ? await toJpegIfNeeded(file) : file;
        media_kind = f.type.startsWith('video/') ? 'video' : 'image';
        media_path = `chat/${await getUid()}/${Date.now()}-${safeName(f.name || 'arquivo')}`;
        await upAnexo(media_path, f);
      }
      return ok(await sb.from('messages').insert({ body: body || '', media_path, media_kind }).select().single());
    },
    mediaUrl(path) { return sb.storage.from('anexos').getPublicUrl(path).data.publicUrl; },
    async deleteMessage(id) { ok(await sb.from('messages').delete().eq('id', id)); },
    subscribeMessages(cb) {
      const ch = sb.channel('chat').on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, cb).subscribe();
      return () => sb.removeChannel(ch);
    }
  };
}

// ---------------------------------------------------------------------
// Modo demonstração (?demo na URL) — dados de exemplo no navegador
// ---------------------------------------------------------------------
function demoApi() {
  const t = todayBR();
  const uid = () => Math.random().toString(36).slice(2, 10);
  const now = Date.now();
  const iso = (msAgo) => new Date(now - msAgo).toISOString();
  const people = [
    { id: 'u1', name: 'Isaac Silva', role: 'admin', avatar: 'alce', stars: 12, email: 'admin@elevate.com', active: true },
    { id: 'u2', name: 'Marina Costa', role: 'gestora', avatar: 'coruja', stars: 18, email: 'gestora@elevate.com', active: true },
    { id: 'u3', name: 'Lucas Lima', role: 'designer_editor', avatar: 'gato', stars: 9, email: 'designer@elevate.com', active: true },
    { id: 'u4', name: 'Bia Rocha', role: 'designer_editor', avatar: 'raposa', stars: 15, email: 'editor@elevate.com', active: true },
    { id: 'u5', name: 'Rafa Mendes', role: 'social_media', avatar: 'sapo', stars: 7, email: 'social@elevate.com', active: true },
    { id: 'u6', name: 'Duda Alves', role: 'trafego', avatar: 'panda', stars: 11, email: 'trafego@elevate.com', active: true }
  ];
  const awards = [];
  people.forEach((p, i) => { for (let k = 0; k < p.stars; k++) awards.push({ id: `aw${i}-${k}`, user_id: p.id, stars: 1, reason: ['Entregou antes do prazo', 'Ajudou o time', 'Cliente elogiou', ''][k % 4], given_by: 'u1', created_at: new Date(Date.now() - ((k * 5 + i * 3) % 60) * 864e5).toISOString() }); });
  const clients = [
    { id: 'c1', name: 'Clínica Sorriso', color: '#2b8fd6', active: true, instagram: 'clinicasorriso', ad_account_id: 'act_111', ad_account_name: 'Clínica Sorriso', ad_alert_threshold: 30 }, { id: 'c2', name: 'Studio Nova', color: '#9b5de5', active: true, instagram: 'studionova', ad_account_id: 'act_222', ad_account_name: 'Studio Nova', ad_alert_threshold: 30 },
    { id: 'c3', name: 'Café Grão', color: '#b5762f', active: true, instagram: 'cafegrao', ig_user_id: '17841400000000003', ig_username: 'cafegrao', fb_page_id: '1003', fb_page_name: 'Café Grão', ad_account_id: 'act_333', ad_account_name: 'Café Grão - Anúncios', ad_alert_threshold: 30 }, { id: 'c4', name: 'Academia Força', active: true }
  ];
  const mk = (title, who, status, prio, extra = {}) => {
    const id = uid();
    return {
      id, root_id: id, title, description: '', priority: prio, task_date: t, due_date: t, assigned_to: who, created_by: 'u2',
      status, justification: '', completed_at: status === 'finalizada' ? iso(3600e3) : null, carried_from: null,
      client_id: null, stage: status === 'finalizada' ? 'revisao_interna' : 'a_fazer', review_note: '', stage_at: iso(5400e3),
      created_at: iso(8 * 3600e3), ...extra
    };
  };
  const past = (d, title, who, status, extra = {}) => mk(title, who, status, 'media', { task_date: addDays(t, d), due_date: addDays(t, d), ...extra });
  const tasks = [
    mk('Carrossel institucional — 5 slides', 'u1', 'finalizada', 'alta', { client_id: 'c1' }),
    mk('Revisar pauta da semana', 'u1', 'pendente', 'media', { description: 'Conferir as pautas com a Marina antes das 16h.' }),
    mk('Aprovar orçamento do cliente', 'u1', 'incompleta', 'urgente', { justification: 'Aguardando retorno do financeiro.', carried_from: 'x', client_id: 'c2' }),
    mk('Reunião de alinhamento com o time', 'u1', 'pendente', 'baixa', { due_date: addDays(t, 2) }),
    mk('Reels do lançamento', 'u4', 'finalizada', 'alta', { client_id: 'c2' }),
    mk('Corte do podcast ep. 12', 'u4', 'pendente', 'media', { client_id: 'c3', stage: 'em_producao' }),
    mk('Peças do feed — novembro', 'u3', 'finalizada', 'media', { client_id: 'c1', stage: 'revisao_cliente', post_format: 'feed', post_at: new Date(Date.now() + 3 * 86400e3).toISOString(), caption: 'Seu sorriso merece cuidado de verdade 💙' }),
    mk('Logo da campanha de verão', 'u3', 'em_alteracao', 'alta', { client_id: 'c4', stage: 'em_alteracao', review_note: 'Cliente pediu o vermelho mais escuro.' }),
    mk('Stories da promoção', 'u3', 'nao_realizada', 'media', { justification: 'Briefing não chegou.', client_id: 'c3' }),
    mk('Agendar posts da semana', 'u5', 'finalizada', 'media', { client_id: 'c3', stage: 'agendamento', post_format: 'carrossel', post_at: new Date(Date.now() + 2 * 86400e3).toISOString(), caption: 'Café quentinho e grão selecionado ☕️ Passa aqui!\n#cafegrao #cafeespecial' }),
    mk('Relatório de campanhas', 'u6', 'incompleta', 'alta', { justification: 'Falta o dado do Google Ads.', client_id: 'c4' }),
    mk('Subir novos criativos', 'u6', 'finalizada', 'urgente', { client_id: 'c2', stage: 'concluido' }),
    ...[-1, -2, -3, -4].flatMap((d) => [
      past(d, `Post diário ${-d}`, 'u1', 'finalizada', { stage: 'concluido', client_id: 'c1' }),
      past(d, `Ajuste de copy ${-d}`, 'u1', d === -2 ? 'incompleta' : 'finalizada', { stage: 'concluido' }),
      past(d, `Arte promocional ${-d}`, 'u3', d === -3 ? 'nao_realizada' : 'finalizada', { stage: 'concluido', client_id: 'c3' }),
      past(d, `Vídeo curto ${-d}`, 'u4', 'finalizada', { stage: 'concluido', client_id: 'c2' }),
      past(d, `Campanha ${-d}`, 'u6', d === -1 ? 'incompleta' : 'finalizada', { stage: 'concluido', client_id: 'c4' })
    ])
  ];
  const attachments = [{ id: 'a1', root_id: tasks[0].root_id, kind: 'link', url: 'https://www.figma.com', name: 'Figma do carrossel', created_by: 'u1' }];
  const pulses = [
    { id: uid(), user_id: 'u3', answer: 'ok', created_at: iso(5 * 3600e3) },
    { id: uid(), user_id: 'u4', answer: 'ok', created_at: iso(4 * 3600e3) },
    { id: uid(), user_id: 'u5', answer: 'devagar', created_at: iso(3 * 3600e3) },
    { id: uid(), user_id: 'u6', answer: 'ok', created_at: iso(2 * 3600e3) },
    { id: uid(), user_id: 'u3', answer: 'devagar', created_at: iso(3600e3) },
    ...[1, 2, 3, 4, 5, 6].flatMap((d) => ['u3', 'u4', 'u5', 'u6'].map((u, i) => ({ id: uid(), user_id: u, answer: (d + i) % 3 ? 'ok' : 'devagar', created_at: iso(d * 86400e3 + i * 3600e3) })))
  ];
  const aiChats = [], aiMsgs = [], checks = [], onbT = [], onbF = [], onbC = [];
  // automação de exemplo com 14 dias de conversas
  const autos = [{ id: 'au1', client_id: 'c3', name: 'Reels do lançamento: e-book grátis', active: true, updated_at: new Date().toISOString(),
    trigger: { source: 'comentario', keywords: ['ebook', 'quero'], match: 'contem', public_replies: ['Te mandei no direct! 📩', 'Corre lá no direct 😉'] },
    flow: { nodes: [
      { id: 'n1', type: 'seguir', text: 'Para receber o e-book, é só seguir o perfil e tocar no botão 😉', button: 'Já segui', yes: 'n2', no: 'n2' },
      { id: 'n2', type: 'mensagem', text: 'Prontinho, {usuario}! Aqui está o seu e-book: cafegrao.com/ebook 📗', buttons: [{ title: 'Quero desconto', next: 'n3' }, { title: 'Só isso, obrigado', next: 'n6' }] },
      { id: 'n3', type: 'pergunta', text: 'Me passa seu WhatsApp com DDD que eu te mando o cupom de 15%?', save_as: 'telefone' },
      { id: 'n4', type: 'acao', kind: 'tag', value: 'cupom-15' },
      { id: 'n5', type: 'humano', text: 'Anotado! O cupom chega em instantes ✅' },
      { id: 'n6', type: 'fim' }
    ] } }];
  const aRuns = [], aEvents = [];
  { let k = 0; const now = Date.now();
    for (let d = 13; d >= 0; d--) for (let i = 0; i < 6 + ((d * 7) % 5); i++) {
      const at = new Date(now - d * 864e5 - i * 3600e3).toISOString(); const id = 'r' + (++k);
      const lead = k % 5 === 0, sold = k % 17 === 0;
      aEvents.push({ automation_id: 'au1', kind: 'interacao', detail: 'comentario', created_at: at });
      if (k % 6 === 0) continue;
      aRuns.push({ id, automation_id: 'au1', client_id: 'c3', igsid: 'u' + k, username: ['ana.l', 'bruno_m', 'carla.s', 'dani', 'edu.r'][k % 5], source: k % 9 === 0 ? 'direct' : 'comentario', status: lead ? 'humano' : 'concluido', data: lead ? { telefone: '1198888' + String(1000 + k).slice(-4) } : {}, tags: lead ? ['cupom-15'] : [], is_lead: lead, sold, sale_value: sold ? 129.9 : null, first_dm_at: new Date(Date.parse(at) + 3000).toISOString(), started_at: at });
      aEvents.push({ automation_id: 'au1', run_id: id, kind: 'gatilho', created_at: at }, { automation_id: 'au1', run_id: id, kind: 'dm', created_at: at });
      aEvents.push({ automation_id: 'au1', run_id: id, kind: 'botao', detail: k % 3 ? 'Quero desconto' : 'Só isso, obrigado', created_at: at });
      if (lead) aEvents.push({ automation_id: 'au1', run_id: id, kind: 'lead', created_at: at });
      if (sold) aEvents.push({ automation_id: 'au1', run_id: id, kind: 'venda', detail: '129.9', created_at: at });
    } }
  const at = (dayOffset, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const events = [
    { id: uid(), title: 'Alinhamento semanal do time', kind: 'reuniao', starts_at: at(0, 10), ends_at: at(0, 11), client_id: null, attendees: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'], private: false, location: '', description: 'Prioridades da semana.', meet_url: 'https://meet.google.com/', created_by: 'u2' },
    { id: uid(), title: 'Gravação Reels', kind: 'gravacao', starts_at: at(0, 15), ends_at: at(0, 17), client_id: 'c3', attendees: ['u3', 'u5'], private: false, location: 'Café Grão', description: '', created_by: 'u2' },
    { id: uid(), title: 'Reunião de resultados', kind: 'reuniao', starts_at: at(2, 14, 30), ends_at: at(2, 15, 30), client_id: 'c1', attendees: ['u2', 'u5'], private: false, location: '', description: '', meet_url: 'https://meet.google.com/', created_by: 'u2' },
    { id: uid(), title: 'Sessão de fotos', kind: 'gravacao', starts_at: at(5, 9), ends_at: at(5, 12), client_id: 'c2', attendees: ['u4'], private: false, location: 'Studio Nova', description: '', created_by: 'u2' }
  ];
  const messages = [
    { id: uid(), user_id: 'u2', body: 'Bom dia, time! Hoje tem entrega da Clínica Sorriso até as 17h.', created_at: iso(3 * 3600e3) },
    { id: uid(), user_id: 'u3', body: 'Feed já está na revisão interna 🙌', created_at: iso(2.5 * 3600e3) },
    { id: uid(), user_id: 'u5', body: 'Vou agendar os posts do Café Grão depois do almoço.', created_at: iso(3600e3) }
  ];
  // relatórios de exemplo
  const seeded = (seed) => () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  function fakeReport(c, since, until) {
    const rnd = seeded(since.split('-').join('') % 9973);
    const days = Math.round((Date.parse(until) - Date.parse(since)) / 864e5) + 1;
    const daily = [...Array(days)].map((_, i) => ({ date: addDays(since, i), value: Math.round(400 + rnd() * 900 + (i % 7 === 5 ? 700 : 0)) }));
    const tot = (k, base) => Math.round(base * (0.8 + rnd() * 0.5));
    const types = ['feed', 'carrossel', 'reels', 'reels', 'carrossel', 'feed', 'story', 'reels'];
    const imgs = ['assets/img/bg-branco.jpg', 'assets/img/og-elevate.jpg', 'assets/img/icon-512.png'];
    const ig = {
      username: c.ig_username || c.instagram || 'cliente', followers: 5321, totals: { reach: tot('r', 21000), views: tot('v', 64000), accounts_engaged: tot('e', 1900), total_interactions: tot('i', 3400), likes: tot('l', 2800), comments: tot('c', 240), shares: tot('s', 180), saves: tot('sv', 310), profile_views: tot('pv', 1500), profile_links_taps: tot('pl', 120), follows: 140, unfollows: 32, reach_by_follow: { FOLLOWER: 8200, NON_FOLLOWER: 12700 }, total_interactions_by_follow: { FOLLOWER: 2300, NON_FOLLOWER: 1100 }, taps_by_button: { UNDEFINED: 29, DIRECTION: 1, CALL: 4, TEXT: 12 } },
      prevTotals: { reach: 18000, views: 61000, accounts_engaged: 2100, total_interactions: 3000, likes: 2500, comments: 260, shares: 150, saves: 280, profile_views: 1400, profile_links_taps: 90 },
      daily, errors: [],
      posts: types.map((t, i) => ({ id: 'p' + i, type: t, caption: ['Café da manhã com vista pro mar ☀️', 'Conheça nossas suítes renovadas', 'Bastidores do fim de semana', 'Promoção de feriado: 3 noites pelo preço de 2', 'Roteiro: 5 praias perto da pousada', 'Depoimento de hóspede', 'Story: check-in', 'Pôr do sol de ontem'][i], date: addDays(since, Math.min(days - 1, i * 3 + 1)) + 'T15:00:00Z', permalink: 'https://www.instagram.com/', thumb: imgs[i % 3], likes: Math.round(80 + rnd() * 400), comments: Math.round(rnd() * 40), reach: Math.round(900 + rnd() * 5000), saves: Math.round(rnd() * 60), shares: Math.round(rnd() * 30) }))
    };
    const fb = { name: c.fb_page_name || c.name, followers: 1830, totals: { page_media_view: tot('fv', 9800), page_post_engagements: tot('fe', 640), page_daily_follows_unique: 24, page_total_actions: 41 }, prevTotals: { page_media_view: 10400, page_post_engagements: 590, page_daily_follows_unique: 18 }, daily: daily.map((x) => ({ date: x.date, value: Math.round(x.value / 3) })), errors: [],
      posts: [0, 1, 2, 3].map((i) => ({ id: 'f' + i, caption: ['Pacote de fim de ano já disponível', 'Nossa piscina aquecida', 'Vagas para o Réveillon', 'Bem-vindos, novos hóspedes!'][i], date: addDays(since, i * 6 + 2) + 'T12:00:00Z', permalink: 'https://www.facebook.com/', thumb: imgs[(i + 1) % 3], reactions: Math.round(20 + rnd() * 120), comments: Math.round(rnd() * 20), shares: Math.round(rnd() * 10) })) };
    const len = days;
    const sum = (o) => o;
    const ads = c.ad_account_id ? {
      name: c.ad_account_name || 'Conta de anúncios', currency: 'BRL',
      totals: sum({ spend: 241.57, reach: 10444, impressions: 23111, frequency: 2.21, clicks: 363, link_clicks: 153, conversations: 33, leads: 0, purchases: 0, result_label: 'Conversas iniciadas', results: 33, cost_per_result: 7.32, ctr: 1.57, cpm: 10.45 }),
      prevTotals: { spend: 210, reach: 9800, impressions: 20500, frequency: 2.09, clicks: 301, link_clicks: 120, conversations: 25, results: 25, cost_per_result: 8.4 },
      daily: daily.map((x) => ({ date: x.date, value: Math.round((5 + rnd() * 6) * 100) / 100 })),
      campaigns: [
        { name: '[MSG] Pacotes de fim de semana', spend: 140.2, results: 21, result_label: 'Conversas iniciadas', cost_per_result: 6.68 },
        { name: '[MSG] Suítes temáticas', spend: 71.37, results: 12, result_label: 'Conversas iniciadas', cost_per_result: 5.95 },
        { name: '[ALCANCE] Perfil', spend: 30, results: 61, result_label: 'Cliques no link', cost_per_result: 0.49 }
      ], errors: [] } : { unavailable: 'A conta de anúncios deste cliente ainda não foi vinculada (Equipe → Clientes → botão do Instagram → Conta de anúncios).' };
    return { client: { id: c.id, name: c.name, logo_url: c.logo_url }, since, until, prev: { since: addDays(since, -len), until: addDays(since, -1) }, ig, fb, ads, generated_at: new Date().toISOString() };
  }
  const plans = [
    { client_id: 'c1', plan_type: 'recorrente', plan_name: 'Plano Social', plan_value: 1800, billing_day: 5, start_date: '2026-01-10' },
    { client_id: 'c2', plan_type: 'recorrente', plan_name: 'Plano Completo', plan_value: 3200, billing_day: 10, start_date: '2026-03-01' },
    { client_id: 'c3', plan_type: 'recorrente', plan_name: 'Plano Social + Tráfego', plan_value: 2400, billing_day: 15, start_date: '2026-05-01' },
    { client_id: 'c4', plan_type: 'avulso', plan_name: '', plan_value: 0, billing_day: 10, start_date: '2026-08-01' }
  ];
  const entries = [
    { id: 'e1', kind: 'receita', source: 'avulso', client_id: 'c4', description: 'Ensaio fotográfico · Academia Força', category: 'Serviço avulso', amount: 950, due_date: addDays(t, -12), paid_at: addDays(t, -10), status: 'pago', notes: '' },
    { id: 'e2', kind: 'custo', source: 'manual', client_id: null, description: 'Adobe Creative Cloud', category: 'Software', amount: 289.9, due_date: addDays(t, -8), paid_at: addDays(t, -8), status: 'pago', notes: '' },
    { id: 'e3', kind: 'custo', source: 'manual', client_id: null, description: 'Freelancer de vídeo', category: 'Terceiros', amount: 600, due_date: addDays(t, 6), paid_at: null, status: 'pendente', notes: '' }
  ];
  const ym = t.slice(0, 7);
  const goals = [
    { id: 'g1', title: 'Faturamento do mês', metric: 'faturamento', period: 'mes', start_date: ym + '-01', end_date: addDays(addDays(ym + '-01', 32).slice(0, 7) + '-01', -1), target: 12000 },
    { id: 'g2', title: 'Clientes recorrentes no ano', metric: 'clientes', period: 'ano', start_date: t.slice(0, 4) + '-01-01', end_date: t.slice(0, 4) + '-12-31', target: 10 }
  ];
  const balances = [
    { client_id: 'c3', account_id: 'act_333', account_name: 'Café Grão - Anúncios', currency: 'BRL', kind: 'prepago', available: 22.4, spend_cap: null, amount_spent: 1830.5, account_status: 1, low: true, error: '', checked_at: new Date(Date.now() - 1200e3).toISOString() },
    { client_id: 'c1', account_id: 'act_111', account_name: 'Clínica Sorriso', currency: 'BRL', kind: 'cartao', available: null, spend_cap: null, amount_spent: 5320, account_status: 1, low: false, error: '', checked_at: new Date(Date.now() - 1200e3).toISOString() },
    { client_id: 'c2', account_id: 'act_222', account_name: 'Studio Nova', currency: 'BRL', kind: 'prepago', available: 184.9, spend_cap: null, amount_spent: 2210, account_status: 1, low: false, error: '', checked_at: new Date(Date.now() - 1200e3).toISOString() }
  ];
  // agendamento automático ao entrar em "Agendamento" com data de postagem
  function autoSchedule(x) {
    if (x.stage !== 'agendamento' || x.scheduled_at || !x.post_at) return;
    const cli = clients.find((c) => c.id === x.client_id);
    Object.assign(x, { scheduled_at: new Date().toISOString(), scheduled_by: x.created_by, publish_status: cli?.ig_user_id ? 'fila' : null, publish_error: '' });
  }
  const demoReports = [];
  [1, 2].forEach((k) => {
    const first = new Date(); first.setUTCDate(1); first.setUTCMonth(first.getUTCMonth() - k);
    const since = first.toISOString().slice(0, 10);
    const end = new Date(first); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
    const until = end.toISOString().slice(0, 10);
    const c = clients.find((x) => x.id === 'c3');
    demoReports.push({ id: 'rep' + k, client_id: 'c3', kind: 'mensal', period_start: since, period_end: until, created_at: new Date().toISOString(), data: fakeReport(c, since, until) });
  });
  const demoLinks = [];
  const demoFeedback = [
    { id: 'f1', report_id: 'rep1', client_id: 'c3', stars: 5, comment: 'Adoramos ver o crescimento do alcance! Os Reels estão bombando.', created_at: iso(3 * 864e5), updated_at: iso(3 * 864e5) },
    { id: 'f2', report_id: 'rep2', client_id: 'c3', stars: 4, comment: 'Bom mês. Queremos mais conteúdo de bastidores.', created_at: iso(33 * 864e5), updated_at: iso(33 * 864e5) }
  ];
  let me = people[0];
  const isRev = () => ['admin', 'gestora', 'social_media'].includes(me.role);
  const isMgr = () => ['admin', 'gestora'].includes(me.role);
  const wait = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 90));
  const store = (k, v) => { try { v === undefined ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* */ } };
  const read = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  let logged = !!read('demo-user');
  if (logged) me = people.find((p) => p.id === read('demo-user')) || people[0];
  let authCb = () => {};
  const msgSubs = new Set();
  const taskSubs = new Set();
  const reads = {};
  const comments = [
    { id: 'cm1', root_id: tasks[7].root_id, user_id: null, author_name: 'Academia Força', body: 'Achamos o vermelho muito claro, pode deixar mais escuro? E aumentar o logo.', from_client: true, kind: 'alteracao', created_at: iso(5 * 3600e3) },
    { id: 'cm2', root_id: tasks[7].root_id, user_id: 'u3', author_name: 'Lucas Lima', body: 'Fechado, ajusto ainda hoje.', from_client: false, kind: 'comentario', created_at: iso(4 * 3600e3) }
  ];
  const latest = () => {
    const m = new Map();
    [...tasks].sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach((x) => m.set(x.root_id, x));
    return [...m.values()];
  };
  return {
    demo: true,
    async session() { return logged ? { user: { id: me.id } } : null; },
    onAuth(cb) { authCb = cb; },
    async signIn(email) {
      me = people.find((p) => p.email === email.toLowerCase()) || people[0];
      logged = true; store('demo-user', me.id); authCb({ user: { id: me.id } });
    },
    async signOut() { logged = false; store('demo-user'); authCb(null); },
    async resetPassword() { await wait(); }, async updatePassword() { await wait(); }, async checkPassword() { await wait(); },
    async me() { return wait(me); },
    async rollover() {},
    async profiles() { return wait(people.filter((p) => p.role !== 'pendente' && p.active && !p.removed_at)); },
    async allProfiles() { return wait(people.filter((p) => !p.removed_at)); },
    async tasks({ date, from, to, userId }) {
      return wait(tasks.filter((x) =>
        (!date || x.task_date === date) && (!from || x.task_date >= from) && (!to || x.task_date <= to) &&
        (!userId || x.assigned_to === userId) && (isRev() || x.assigned_to === me.id)));
    },
    async pipeline() { return wait(latest().filter((x) => isRev() || x.assigned_to === me.id)); },
    async reorderBoard(roots) { roots.forEach((r, i) => tasks.filter((x) => (x.root_id || x.id) === r).forEach((x) => (x.board_pos = i + 1))); return wait(); },
    async duplicateTask(t) { const n = await this.createTask({ ...t, id: undefined, title: `${t.title} (cópia)`, stage: 'a_fazer' }); n.task_date = todayBR(); return n; },
    async createTask(x) {
      const n = mk(x.title, x.assigned_to || me.id, 'pendente', x.priority, { ...x, created_at: new Date().toISOString(), stage: 'a_fazer' });
      if (!isMgr()) n.assigned_to = me.id;
      tasks.push(n); return wait(n);
    },
    async updateTask(id, patch) {
      const x = tasks.find((k) => k.id === id);
      const was = x.status;
      Object.assign(x, patch);
      if (x.status === 'finalizada' && was !== 'finalizada') {
        x.completed_at = new Date().toISOString();
        if (['a_fazer', 'em_producao', 'em_alteracao'].includes(x.stage)) { x.stage = 'revisao_interna'; x.stage_at = x.completed_at; }
      } else if (x.status !== 'finalizada') {
        x.completed_at = null;
        if (was === 'finalizada' && x.stage === 'revisao_interna') x.stage = x.review_note ? 'em_alteracao' : 'em_producao';
      }
      return wait(x);
    },
    async deleteTask(id) {
      const root = tasks.find((k) => k.id === id)?.root_id;
      for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].root_id === root) tasks.splice(i, 1);
      taskSubs.forEach((cb) => cb('tasks'));
    },
    async comments(rootId) { return wait(comments.filter((c) => c.root_id === rootId)); },
    async addComment(rootId, body) { const c = { id: uid(), root_id: rootId, user_id: me.id, author_name: me.name, body, from_client: false, kind: 'comentario', created_at: new Date().toISOString() }; comments.push(c); taskSubs.forEach((cb) => cb('comments', rootId)); return wait(c); },
    async deleteComment(id) { comments.splice(comments.findIndex((c) => c.id === id), 1); },
    subscribeTasks(cb) { taskSubs.add(cb); return () => taskSubs.delete(cb); },
    subscribeNotices(uid, cb) { window.__elvtNotice = cb; return () => { window.__elvtNotice = null; }; },
    async taskById(id) { return wait(tasks.find((k) => k.id === id) || null); },
    async stageLog(rootId) {
      const x = latest().find((k) => (k.root_id || k.id) === rootId); if (!x) return wait([]);
      const h = new Date(Date.now() - 3 * 3600e3).toISOString();
      return wait([{ from_stage: null, to_stage: 'a_fazer', user_id: x.created_by, via: 'equipe', created_at: h }, ...(x.stage !== 'a_fazer' ? [{ from_stage: 'a_fazer', to_stage: x.stage, user_id: x.assigned_to, via: x.stage === 'agendamento' ? 'cliente' : 'equipe', created_at: x.stage_at || h }] : [])]);
    },
    async unreadComments() {
      const n = {}; comments.filter((c) => c.user_id !== me.id && !(reads[c.root_id] >= c.created_at)).forEach((c) => { n[c.root_id] = (n[c.root_id] || 0) + 1; }); return wait(n);
    },
    async markCommentsRead(rootId) { reads[rootId] = new Date().toISOString(); },
    async startTask(id, start = true) { const x = tasks.find((k) => k.id === id); Object.assign(x, { stage: start ? 'em_producao' : 'a_fazer', status: start ? 'incompleta' : 'nao_realizada', stage_at: new Date().toISOString() }); },
    async review(id, action, note = '', stage = null) {
      const x = tasks.find((k) => k.id === id);
      if (!x.reviewer_id) tasks.filter((k) => (k.root_id || k.id) === (x.root_id || x.id)).forEach((k) => { k.reviewer_id = me.id; });
      if (action === 'mover') {
        if (stage === 'em_alteracao') return this.review(id, 'alterar', note);
        x.status = ['a_fazer'].includes(stage) ? 'nao_realizada' : stage === 'em_producao' ? 'incompleta' : 'finalizada';
        if (x.status !== 'finalizada') x.completed_at = null;
        Object.assign(x, { stage, stage_at: new Date().toISOString() }); autoSchedule(x); return;
      }
      const nowIso = new Date().toISOString();
      if (action === 'alterar') {
        if (x.task_date === t && x.status !== 'finalizada') Object.assign(x, { status: 'incompleta', stage: 'em_alteracao', review_note: note, stage_at: nowIso });
        else {
          x.stage = 'em_alteracao'; x.stage_at = nowIso;
          tasks.push({ ...x, id: uid(), task_date: t, due_date: x.due_date > t ? x.due_date : t, status: 'em_alteracao', justification: '', review_note: note, completed_at: null, carried_from: null, created_at: nowIso });
        }
        return;
      }
      const nxt = { revisao_interna: 'revisao_cliente', revisao_cliente: 'agendamento', agendamento: 'concluido' }[x.stage];
      Object.assign(x, { stage: nxt, stage_at: nowIso });
      autoSchedule(x);
    },
    async updateProfile(id, patch) { const p = people.find((k) => k.id === id); Object.assign(p, patch); return wait(p); },
    async automations() { return wait([...autos]); },
    async saveAutomation(a) { if (a.id) { Object.assign(autos.find((x) => x.id === a.id), a, { updated_at: new Date().toISOString() }); return wait(a); } const x = { ...a, id: uid(), updated_at: new Date().toISOString() }; autos.unshift(x); return wait(x); },
    async deleteAutomation(id) { autos.splice(autos.findIndex((x) => x.id === id), 1); },
    async automationRuns(id) { return wait(aRuns.filter((r) => r.automation_id === id)); },
    async automationEvents(id, since) { return wait(aEvents.filter((e) => e.automation_id === id && e.created_at >= since)); },
    async markSale(run, sold, value) { const r = aRuns.find((x) => x.id === run.id); Object.assign(r, { sold, sale_value: sold ? value : null }); if (sold) aEvents.push({ automation_id: r.automation_id, run_id: r.id, kind: 'venda', detail: String(value), created_at: new Date().toISOString() }); return wait(r); },
    async igSubscribe() { return wait({ ok: true }); },
    async igMedia() {
      const caps = ['Reels do lançamento: comente EBOOK e receba grátis', 'Bastidores do fim de semana', 'Promoção de feriado', 'Conheça nossas suítes', 'Café da manhã com vista', 'Depoimento de hóspede', 'Roteiro: 5 praias', 'Pôr do sol'];
      const imgs = ['assets/img/og-elevate.jpg', 'assets/img/bg-branco.jpg', 'assets/img/icon-512.png'];
      return wait({ media: caps.map((c, i) => ({ id: 'M' + (i + 1), caption: c, media_type: i % 3 === 0 ? 'VIDEO' : i % 3 === 1 ? 'CAROUSEL_ALBUM' : 'IMAGE', thumbnail_url: imgs[i % 3], media_url: imgs[i % 3], permalink: 'https://www.instagram.com/', timestamp: new Date(Date.now() - i * 2.5 * 864e5).toISOString(), comments_count: 40 - i * 4 })), after: null });
    },
    async caStatus() { const on = sessionStorage.getItem('demo-ca') === '1'; return wait(on ? { connected: true, company: 'Elevate Marketing Ltda', connected_at: new Date(Date.now() - 864e5).toISOString(), config: JSON.parse(sessionStorage.getItem('demo-ca-cfg') || '{}'), last_sync_at: new Date().toISOString(), last_result: { clients_sent: 1, entries_sent: 3, created: 2, updated: 5, removed: 0, errors: 0 }, pending: 0, errors: 0 } : { connected: false }); },
    async contaazul(body) {
      if (body.action === 'start') { sessionStorage.setItem('demo-ca', '1'); return { url: body.return_to + (body.return_to.includes('?') ? '&' : '?') + 'contaazul=ok' }; }
      if (body.action === 'disconnect') { sessionStorage.removeItem('demo-ca'); return { ok: true }; }
      if (body.action === 'options') return wait({ contas: [{ id: 'a1', nome: 'Conta corrente Itaú', padrao: true }, { id: 'a2', nome: 'Caixinha', padrao: false }], receitas: [{ id: 'r1', nome: 'Serviços de marketing' }, { id: 'r2', nome: 'Tráfego pago' }], custos: [{ id: 'd1', nome: 'Softwares' }, { id: 'd2', nome: 'Freelancers' }] });
      if (body.action === 'config') { sessionStorage.setItem('demo-ca-cfg', JSON.stringify(body.config)); return wait({ ok: true }); }
      return wait({ ok: true, full: !!body.full, clients_sent: 0, entries_sent: 1, created: 0, updated: 2, removed: 0, errors: 0 });
    },
    async googleStatus() { return wait({ connected: sessionStorage.getItem('demo-google') === '1', email: 'agencia@elevate.com' }); },
    async google(body) {
      if (body.action === 'start') { sessionStorage.setItem('demo-google', '1'); return { url: body.return_to + (body.return_to.includes('?') ? '&' : '?') + 'google=ok' }; }
      if (body.action === 'disconnect') { sessionStorage.removeItem('demo-google'); return { ok: true }; }
      if (body.action === 'list_events') { const at = (d, h) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.toISOString(); }; return wait({ connected: true, events: [{ id: 'g1', title: 'Call com fornecedor (Google)', starts_at: at(0, 16), ends_at: at(0, 17), all_day: false, meet_url: 'https://meet.google.com/xyz', html_link: 'https://calendar.google.com/', location: '' }, { id: 'g2', title: 'Feriado bancário', starts_at: at(3, 0), ends_at: at(4, 0), all_day: true, html_link: 'https://calendar.google.com/', location: '' }] }); }
      if (body.action === 'meet') return wait({ meet_url: 'https://meet.google.com/abc-defg-hij', event_id: 'demo' });
      if (body.action === 'drive_folder') { const c = clients.find((x) => x.id === body.client_id); c.drive_folder_url = c.drive_folder_url || 'https://drive.google.com/drive/'; return wait({ url: c.drive_folder_url }); }
      return {};
    },
    async onbTemplates() { return wait([...onbT]); },
    async saveOnbTemplate(t) { if (t.id) { Object.assign(onbT.find((x) => x.id === t.id), t, { updated_at: new Date().toISOString() }); return wait(t); } const x = { ...t, id: uid(), updated_at: new Date().toISOString() }; onbT.unshift(x); return wait(x); },
    async deleteOnbTemplate(id) { onbT.splice(onbT.findIndex((x) => x.id === id), 1); },
    async onbForms() { return wait([...onbF]); },
    async newOnbForm(templateId, clientId, days) {
      const tpl = onbT.find((x) => x.id === templateId);
      const f = { id: uid(), template_id: templateId, client_id: clientId, kind: tpl.kind || 'onboarding', name: tpl.name, steps: tpl.steps, consent_text: tpl.consent_text, token: 'demo', expires_at: new Date(Date.now() + days * 864e5).toISOString(), status: 'aberto', answers: {}, current_step: 0, created_at: new Date().toISOString(), created_by: me.id };
      onbF.unshift(f); return wait({ id: f.id, token: f.token, expires_at: f.expires_at });
    },
    async deleteOnbForm(id) { onbF.splice(onbF.findIndex((x) => x.id === id), 1); },
    async renewOnbForm(id, days) { const f = onbF.find((x) => x.id === id); f.expires_at = new Date(Date.now() + days * 864e5).toISOString(); return wait({ id, token: f.token, expires_at: f.expires_at }); },
    async onbChecklists(kind) { return wait(onbC.filter((x) => x.kind === kind)); },
    async saveOnbChecklist(row) { if (row.id) { Object.assign(onbC.find((x) => x.id === row.id), row); return wait(row); } const x = { ...row, id: uid() }; onbC.push(x); return wait(x); },
    async checklist(rootId) { return wait(checks.filter((c) => c.root_id === rootId)); },
    async addCheck(rootId, text, position) { const c = { id: uid(), root_id: rootId, text, position, done: false, created_by: me.id }; checks.push(c); return wait(c); },
    async setCheck(id, done) { const c = checks.find((k) => k.id === id); Object.assign(c, { done, done_by: done ? me.id : null }); return wait(c); },
    async deleteCheck(id) { checks.splice(checks.findIndex((k) => k.id === id), 1); },
    async starAwards(from, to) {
      return wait(awards.filter((a) => (!from || a.created_at.slice(0, 10) >= from) && (!to || a.created_at.slice(0, 10) <= to)).sort((a, b) => b.created_at.localeCompare(a.created_at)));
    },
    async giveStars(userId, stars, reason = '') {
      awards.push({ id: uid(), user_id: userId, stars, reason, given_by: me.id, created_at: new Date().toISOString() });
      const p = people.find((k) => k.id === userId); p.stars = Math.max(0, awards.filter((a) => a.user_id === userId).reduce((s, a) => s + a.stars, 0));
    },
    async sendToReview(id) { const x = tasks.find((k) => k.id === id); Object.assign(x, { stage: 'revisao_interna', status: 'finalizada', completed_at: new Date().toISOString(), stage_at: new Date().toISOString() }); },
    async events(from, to) { return wait(events.filter((e) => e.starts_at >= from && e.starts_at < to).sort((a, b) => a.starts_at.localeCompare(b.starts_at))); },
    async saveEvent(e) {
      if (e.id) { const x = events.find((k) => k.id === e.id); Object.assign(x, e); return wait(x); }
      const x = { attendees: [], private: false, location: '', description: '', ...e, id: uid(), created_by: me.id, created_at: new Date().toISOString() }; events.push(x); return wait(x);
    },
    async deleteEvent(id) { events.splice(events.findIndex((k) => k.id === id), 1); },
    async aiChats() { return wait([...aiChats].sort((a, b) => b.updated_at.localeCompare(a.updated_at))); },
    async aiMessages(chatId) { return wait(aiMsgs.filter((m) => m.chat_id === chatId)); },
    async aiUpload(file) { return wait({ url: URL.createObjectURL(file), mime: file.type, name: file.name }); },
    async aiDeleteChat(id) { aiChats.splice(aiChats.findIndex((c) => c.id === id), 1); },
    async aiSend({ chat_id, agent, message, attachments = [] }) {
      let chat = aiChats.find((c) => c.id === chat_id);
      if (!chat) { chat = { id: uid(), user_id: me.id, agent: agent || me.role, title: message.slice(0, 60), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; aiChats.push(chat); }
      aiMsgs.push({ id: uid(), chat_id: chat.id, role: 'user', content: message, attachments, created_at: new Date().toISOString() });
      await new Promise((r) => setTimeout(r, 700));
      const reply = /legenda/i.test(message)
        ? 'Aqui vai uma sugestão:\n\n**Legenda**\nCafé fresquinho, vista pro mar e nenhuma pressa. ☕🌊\nReserve seu fim de semana pelo link da bio.\n\n#pousada #fimdesemana #viagem\n\nQuer uma versão mais curta para o story?'
        : '(Modo demonstração) No CRM de verdade eu respondo com o Gemini, usando suas demandas, clientes e relatórios.\n\n**Resumo do seu dia**\n- 3 demandas para hoje, 1 com prioridade **Urgente**\n- 1 peça aguardando revisão interna\n\nPosso escrever uma legenda, explicar uma métrica ou montar uma pauta.';
      aiMsgs.push({ id: uid(), chat_id: chat.id, role: 'model', content: reply, created_at: new Date().toISOString() });
      chat.updated_at = new Date().toISOString();
      return { chat_id: chat.id, title: chat.title, agent: chat.agent, reply };
    },
    async settings() { let v = '{}'; try { v = sessionStorage.getItem('demo-settings') || '{}'; } catch { /* */ } return wait(JSON.parse(v)); },
    async saveSettings(data) { if (me.role !== 'admin') throw new Error('Só o administrador altera as configurações'); store('demo-settings', JSON.stringify(data)); return wait(data); },
    async uploadCompanyLogo(file) { return URL.createObjectURL(file); },
    async uploadPhoto(file) {
      const blob = await squareImage(file);
      me.photo_url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      return wait(me);
    },
    async removePhoto() { me.photo_url = null; return wait(me); },
    async createMember({ name, email, role }) { people.push({ id: uid(), name, email, role, avatar: 'alce', stars: 0, active: true }); },
    async team(body) { if (body.action === 'status') return wait({ users: {} }); return wait({ ok: true }); },
    async resendConfirmation() { await wait(); },
    async setMember(id, name, role) { Object.assign(people.find((k) => k.id === id), { name, role }); },
    async clients() { return wait(clients.filter((c) => !c.removed_at)); },
    async createClient(name) { const c = { id: uid(), name, active: true }; clients.push(c); return wait(c); },
    async updateClient(id, patch) { const c = clients.find((k) => k.id === id); Object.assign(c, patch); return wait(c); },
    async attachments(rootId) { return wait(attachments.filter((a) => a.root_id === rootId)); },
    async addLink(rootId, url, name) { const a = { id: uid(), root_id: rootId, kind: 'link', url, name: name || url, created_by: me.id }; attachments.push(a); return wait(a); },
    async addFile(rootId, file) { const a = { id: uid(), root_id: rootId, kind: 'file', path: URL.createObjectURL(file), name: file.name, created_by: me.id }; attachments.push(a); return wait(a); },
    async fileUrl(path) { return path; },
    async uploadClientLogo(clientId, file) {
      const blob = await squareImage(file, 300);
      const c = clients.find((k) => k.id === clientId);
      c.logo_url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      c.color = (await dominantColor(blob)) || c.color;
      return wait(c);
    },
    async approvalLink(rootId) {
      const x = latest().find((k) => k.root_id === rootId);
      return x && x.stage === 'revisao_cliente' ? { token: 'demo', root_id: rootId, created_at: x.stage_at, expires_at: new Date(Date.now() + 6 * 86400e3).toISOString(), used_at: null } : null;
    },
    async newApprovalLink() { return 'demo'; },
    async removeClient(id) { Object.assign(clients.find((c) => c.id === id), { removed_at: new Date().toISOString(), active: false }); },
    async removeMember(id) { Object.assign(people.find((x) => x.id === id), { removed_at: new Date().toISOString(), active: false }); },
    async plans() { return wait(plans); },
    async savePlan(clientId, plan) { const i = plans.findIndex((x) => x.client_id === clientId); const row = { client_id: clientId, ...plan }; if (i >= 0) plans[i] = { ...plans[i], ...row }; else plans.push(row); return wait(row); },
    async adBalances() { return wait(balances); },
    async adHistory(clientId) { return wait([...Array(24)].map((_, i) => ({ client_id: clientId, available: Math.max(0, (balances.find((b) => b.client_id === clientId)?.available ?? 0) + i * 4.2), checked_at: new Date(Date.now() - i * 3600e3).toISOString() }))); },
    async refreshBalances() { await new Promise((r) => setTimeout(r, 600)); balances.forEach((b) => (b.checked_at = new Date().toISOString())); return { atualizados: balances.length, baixos: balances.filter((b) => b.low).length }; },
    async setThreshold(clientId, value) { const c = clients.find((x) => x.id === clientId); c.ad_alert_threshold = value; const b = balances.find((x) => x.client_id === clientId); if (b) b.low = b.available !== null && b.available <= value; },
    async financeSync() {
      const cur = todayBR().slice(0, 7) + '-01';
      plans.filter((p) => p.plan_type === 'recorrente' && p.plan_value > 0).forEach((p) => {
        for (let k = 2; k >= 0; k--) {
          const d = new Date(cur + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - k); const comp = d.toISOString().slice(0, 10);
          if (comp < p.start_date.slice(0, 7) + '-01') continue;
          if (!entries.some((e) => e.source === 'plano' && e.client_id === p.client_id && e.competence === comp)) {
            const c = clients.find((x) => x.id === p.client_id);
            entries.push({ id: uid(), kind: 'receita', source: 'plano', client_id: p.client_id, competence: comp, description: `${p.plan_name || 'Plano mensal'} · ${c.name}`, category: 'Plano recorrente', amount: p.plan_value, due_date: comp.slice(0, 8) + String(p.billing_day).padStart(2, '0'), paid_at: k > 0 ? comp.slice(0, 8) + String(p.billing_day).padStart(2, '0') : null, status: k > 0 ? 'pago' : 'pendente', notes: '' });
          }
        }
      });
      return 0;
    },
    async entries(from, to) { return wait(entries.filter((e) => (e.due_date >= from && e.due_date <= to) || (e.paid_at && e.paid_at >= from && e.paid_at <= to))); },
    async addEntry(e) { const row = { id: uid(), status: 'pendente', notes: '', source: 'manual', ...e }; entries.push(row); return wait(row); },
    async updateEntry(id, patch) { const e = entries.find((x) => x.id === id); Object.assign(e, patch); return wait(e); },
    async deleteEntry(id) { entries.splice(entries.findIndex((x) => x.id === id), 1); },
    async goals() { return wait(goals); },
    async saveGoal(g) { if (g.id) { Object.assign(goals.find((x) => x.id === g.id), g); return wait(g); } const row = { ...g, id: uid() }; goals.push(row); return wait(row); },
    async deleteGoal(id) { goals.splice(goals.findIndex((x) => x.id === id), 1); },
    async goalsProgress() {
      const t = todayBR();
      return wait(goals.filter((g) => g.end_date >= addDays(t, -31)).map((g) => ({ ...g, current: g.metric === 'faturamento'
        ? entries.filter((e) => e.kind === 'receita' && e.status === 'pago' && e.paid_at >= g.start_date && e.paid_at <= g.end_date).reduce((a, e) => a + Number(e.amount), 0)
        : plans.filter((p) => p.plan_type === 'recorrente' && !clients.find((c) => c.id === p.client_id)?.removed_at).length })));
    },
    async confirmSchedule(id, postAt, caption, format) {
      const x = tasks.find((k) => k.id === id);
      const cli = clients.find((c) => c.id === x.client_id);
      tasks.filter((k) => k.root_id === x.root_id).forEach((k) => Object.assign(k, { post_at: postAt, caption, post_format: format || null, scheduled_at: new Date().toISOString(), scheduled_by: me.id, publish_status: cli?.ig_user_id ? 'fila' : null, publish_error: '' }));
    },
    async reports(clientId) { return wait(demoReports.filter((r) => r.client_id === clientId)); },
    async lastReports() { return wait(demoReports); },
    async report(id) { return wait(demoReports.find((r) => r.id === id)); },
    async deleteReport(id) { demoReports.splice(demoReports.findIndex((r) => r.id === id), 1); },
    async reportLink(reportId) { return demoLinks.find((l) => l.report_id === reportId) || null; },
    async newReportLink(reportId) { const l = { token: 'demo', report_id: reportId, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }; demoLinks.unshift(l); return 'demo'; },
    async feedbacks() {
      return wait(demoFeedback.map((f) => { const r = demoReports.find((x) => x.id === f.report_id); return { ...f, reports: r ? { id: r.id, period_start: r.period_start, period_end: r.period_end, kind: r.kind } : null }; }));
    },
    async generateReport(clientId, since, until, kind = 'personalizado') {
      await new Promise((r) => setTimeout(r, 700));
      const c = clients.find((k) => k.id === clientId);
      const r = { id: uid(), client_id: clientId, kind, period_start: since, period_end: until, created_at: new Date().toISOString(), data: fakeReport(c, since, until) };
      demoReports.unshift(r); return wait(r);
    },
    async igAccounts() {
      await new Promise((r) => setTimeout(r, 500));
      return {
        accounts: [{ id: '17841400000000001', username: 'a2pousadaap', page: 'A2 Pousada', page_id: '1001', picture: '' }, { id: '17841400000000002', username: 'fisioclinic', page: 'Fisioclinic', page_id: '1002', picture: '' }, { id: '', username: '', page: 'Conta Livre', page_id: '1009', picture: '' }],
        adaccounts: [{ id: 'act_111', name: 'A2 Pousada - Anúncios', currency: 'BRL' }, { id: 'act_222', name: 'Fisioclinic', currency: 'BRL' }]
      };
    },
    async publishNow(id) {
      const x = tasks.find((k) => k.id === id);
      const nowIso = new Date().toISOString();
      tasks.filter((k) => k.root_id === x.root_id).forEach((k) => Object.assign(k, { publish_status: 'publicado', ig_permalink: 'https://www.instagram.com/', published_at: nowIso, stage: 'concluido', stage_at: nowIso }));
      return { verificados: 1 };
    },
    async unconfirmSchedule(id) {
      const x = tasks.find((k) => k.id === id);
      tasks.filter((k) => k.root_id === x.root_id).forEach((k) => Object.assign(k, { scheduled_at: null, scheduled_by: null }));
    },
    async deleteAttachment(id) { attachments.splice(attachments.findIndex((a) => a.id === id), 1); },
    async pulse(answer) { pulses.push({ id: uid(), user_id: me.id, answer, created_at: new Date().toISOString() }); },
    async savePushSub() {}, async deletePushSub() {}, async pushTest() { return { sent: 1 }; },
    async pulses(since) { return wait(pulses.filter((p) => p.created_at >= since && (isMgr() || p.user_id === me.id))); },
    async messages() { return wait(messages); },
    mediaUrl(path) { return path; },
    async sendMessage(body, file) {
      const m = { id: uid(), user_id: me.id, body: body || '', created_at: new Date().toISOString() };
      if (file) { m.media_kind = file.type.startsWith('video/') ? 'video' : 'image'; m.media_path = URL.createObjectURL(file); }
      messages.push(m); msgSubs.forEach((cb) => cb({ eventType: 'INSERT', new: m })); return wait(m);
    },
    async deleteMessage(id) { messages.splice(messages.findIndex((m) => m.id === id), 1); msgSubs.forEach((cb) => cb({ eventType: 'DELETE' })); },
    subscribeMessages(cb) { msgSubs.add(cb); return () => msgSubs.delete(cb); }
  };
}

const DEMO = new URLSearchParams(location.search).has('demo');
// Cache das leituras mais pesadas: a tela abre na hora com o que já foi carregado e
// busca a versão nova em segundo plano (se mudou, avisa com o evento 'elvt:fresh').
// Qualquer gravação (criar, mover, comentar...) limpa o cache.
const READS = new Set(['pipeline', 'tasks', 'events', 'feedbacks', 'goalsProgress', 'profiles', 'clients']);
const FRESH_MS = 15000, KEEP_MS = 10 * 60000;
function withCache(a) {
  const memo = new Map();
  const clear = () => memo.clear();
  const wrapped = new Proxy(a, {
    get(t, k) {
      const v = t[k];
      if (typeof v !== 'function' || k === 'clearCache') return v;
      if (READS.has(k)) {
        return (...args) => {
          const key = k + JSON.stringify(args);
          const c = memo.get(key);
          const fetchIt = () => {
            const p = v.apply(t, args).then((d) => {
              const old = memo.get(key);
              memo.set(key, { t: Date.now(), d, s: JSON.stringify(d) });
              return { d, changed: old && old.s !== memo.get(key).s };
            });
            p.catch(() => memo.delete(key));
            return p;
          };
          if (c && Date.now() - c.t < FRESH_MS) return Promise.resolve(c.d);
          if (c && Date.now() - c.t < KEEP_MS) {
            if (!c.loading) {
              c.loading = true;
              fetchIt().then((r) => { if (r.changed) window.dispatchEvent(new CustomEvent('elvt:fresh')); }).catch(() => { c.loading = false; });
            }
            return Promise.resolve(c.d);
          }
          return fetchIt().then((r) => r.d);
        };
      }
      if (!/^(add|create|delete|remove|save|update|set|give|start|send|review|reorder|duplicate|confirm|unconfirm|publish|mark|new|renew|upload|refresh|generate|rollover|financeSync|igSubscribe|aiSend|aiDelete)/.test(k)) return v.bind(t);
      // gravação: limpa o cache depois
      return (...args) => { const r = v.apply(t, args); Promise.resolve(r).finally(clear).catch(() => {}); return r; };
    }
  });
  a.clearCache = clear;
  return wrapped;
}
export const api = withCache(DEMO ? demoApi() : supabaseApi());

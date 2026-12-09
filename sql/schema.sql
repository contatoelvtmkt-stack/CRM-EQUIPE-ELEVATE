-- =====================================================================
-- CRM EQUIPE ELEVATE — estrutura do banco (Supabase / Postgres)
-- Rode este arquivo inteiro no Supabase: SQL Editor → New query → Run.
-- Pode rodar quantas vezes quiser: ele cria o que falta e atualiza o que
-- já existe, sem apagar dados.
-- =====================================================================

-- ---------- Perfis ----------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  name        text not null default '',
  role        text not null default 'pendente',
  avatar      text not null default 'capivara',
  stars       int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.profiles add column if not exists photo_url text;
alter table public.profiles add column if not exists removed_at timestamptz;

-- cargos: designer e editor viraram um só ("Designer / Editor")
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles set role = 'designer_editor' where role in ('designer', 'editor');
-- funções: as padrão e as criadas pelo administrador (ver "Funções personalizadas" mais abaixo)
alter table public.profiles add constraint profiles_role_check check (role ~ '^[a-z][a-z0-9_]{1,39}$');

-- ---------- Clientes --------------------------------------------------
create table if not exists public.clients (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.clients add column if not exists logo_url text;
alter table public.clients add column if not exists notes text not null default '';
alter table public.clients add column if not exists removed_at timestamptz;
alter table public.clients add column if not exists ad_alert_threshold numeric(12,2) not null default 30;
alter table public.clients add column if not exists color text;
alter table public.clients add column if not exists instagram text;
-- conta do Instagram usada para publicar (vinculada pelo token do usuário do sistema)
alter table public.clients add column if not exists ig_user_id  text;
alter table public.clients add column if not exists ig_username text;
alter table public.clients add column if not exists fb_page_id  text;
alter table public.clients add column if not exists fb_page_name text;
alter table public.clients add column if not exists ad_account_id   text;
alter table public.clients add column if not exists ad_account_name text;

-- ---------- Relatórios (Instagram e Facebook) ---------------------------
create table if not exists public.reports (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients(id) on delete cascade,
  kind         text not null default 'personalizado' check (kind in ('mensal','personalizado')),
  period_start date not null,
  period_end   date not null,
  data         jsonb not null default '{}',
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (client_id, kind, period_start, period_end)
);
create index if not exists reports_client on public.reports (client_id, period_start desc);

-- ---------- Tarefas ---------------------------------------------------
create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  description   text not null default '',
  priority      text not null default 'media'
                check (priority in ('baixa','media','alta','urgente')),
  task_date     date not null default (now() at time zone 'America/Sao_Paulo')::date,
  due_date      date not null default (now() at time zone 'America/Sao_Paulo')::date,
  assigned_to   uuid not null references public.profiles(id) on delete cascade,
  created_by    uuid not null references public.profiles(id) on delete cascade,
  status        text not null default 'pendente',
  justification text not null default '',
  completed_at  timestamptz,
  carried_from  uuid unique references public.tasks(id) on delete set null,
  created_at    timestamptz not null default now()
);
alter table public.tasks add column if not exists client_id   uuid references public.clients(id) on delete set null;
alter table public.tasks add column if not exists stage       text not null default 'a_fazer';
alter table public.tasks add column if not exists root_id     uuid;
alter table public.tasks add column if not exists review_note text not null default '';
alter table public.tasks add column if not exists stage_at    timestamptz not null default now();
-- publicação
alter table public.tasks add column if not exists post_at      timestamptz;
alter table public.tasks add column if not exists caption      text not null default '';
alter table public.tasks add column if not exists post_format  text;
alter table public.tasks add column if not exists scheduled_at timestamptz;
alter table public.tasks add column if not exists scheduled_by uuid references public.profiles(id) on delete set null;
alter table public.tasks add column if not exists publish_status  text;
alter table public.tasks add column if not exists publish_error   text not null default '';
alter table public.tasks add column if not exists ig_container_id text;
alter table public.tasks add column if not exists ig_media_id     text;
alter table public.tasks add column if not exists ig_permalink    text;
alter table public.tasks add column if not exists published_at    timestamptz;
alter table public.tasks drop constraint if exists tasks_publish_status_check;
alter table public.tasks add constraint tasks_publish_status_check
  check (publish_status is null or publish_status in ('fila','processando','publicando','publicado','erro'));
alter table public.tasks drop constraint if exists tasks_post_format_check;
alter table public.tasks add constraint tasks_post_format_check
  check (post_format is null or post_format in ('feed','carrossel','reels','story'));

-- status do dia: "parcial" virou "incompleta"; nova "em_alteracao"
alter table public.tasks drop constraint if exists tasks_status_check;
update public.tasks set status = 'incompleta' where status = 'parcial';
alter table public.tasks add constraint tasks_status_check
  check (status in ('pendente','finalizada','incompleta','nao_realizada','em_alteracao'));

alter table public.tasks drop constraint if exists tasks_stage_check;
alter table public.tasks add constraint tasks_stage_check
  check (stage in ('a_fazer','em_producao','em_alteracao','revisao_interna','revisao_cliente','agendamento','concluido'));

-- root_id = id da "peça" original; as cópias dos dias seguintes apontam para ela
update public.tasks t set root_id = coalesce(
  (with recursive c as (select id, carried_from from public.tasks where id = t.id
                        union all select p.id, p.carried_from from public.tasks p join c on p.id = c.carried_from)
   select id from c where carried_from is null limit 1), t.id)
 where root_id is null;

create index if not exists tasks_assigned_date on public.tasks (assigned_to, task_date);
create index if not exists tasks_date on public.tasks (task_date);
create index if not exists tasks_root on public.tasks (root_id, created_at desc);

-- ---------- Anexos (links e arquivos), presos à peça (root_id) ---------
create table if not exists public.task_attachments (
  id         uuid primary key default gen_random_uuid(),
  root_id    uuid not null,
  kind       text not null check (kind in ('link','file')),
  url        text not null default '',
  path       text not null default '',
  name       text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists task_attachments_root on public.task_attachments (root_id);

-- ---------- Registro de estrelas (1 por dia perfeito) ------------------
create table if not exists public.star_days (
  user_id  uuid references public.profiles(id) on delete cascade,
  day      date,
  earned   boolean not null,
  primary key (user_id, day)
);

-- ---------- Jeremias: energia do time ----------------------------------
create table if not exists public.pulses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  answer     text not null check (answer in ('ok','devagar')),
  created_at timestamptz not null default now()
);
create index if not exists pulses_created on public.pulses (created_at desc);

-- ---------- Chat da equipe ---------------------------------------------
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_created on public.messages (created_at desc);
-- chat: foto e vídeo
alter table public.messages add column if not exists media_path text;
alter table public.messages add column if not exists media_kind text;
alter table public.messages alter column body set default '';
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages drop constraint if exists messages_conteudo;
alter table public.messages add constraint messages_conteudo check (
  length(body) <= 2000 and (length(body) > 0 or media_path is not null)
  and (media_kind is null or media_kind in ('image', 'video')));

-- ---------- Funções auxiliares ------------------------------------------
create or replace function public.today_br() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- usado pelas funções internas para pular as travas dos gatilhos
create or replace function public.bypass() returns boolean
language sql stable as $$ select coalesce(current_setting('app.bypass', true), '') = 'on' $$;

-- ---------- Configurações da plataforma (só o admin altera) ----------------
create table if not exists public.app_settings (
  id         int primary key default 1 check (id = 1),
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- quais funções têm uma permissão (o admin sempre tem todas)
create or replace function public.perm_roles(p_key text, p_default text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array(select jsonb_array_elements_text(data->'perms'->p_key)) from public.app_settings
      where id = 1 and jsonb_typeof(data->'perms'->p_key) = 'array'),
    p_default)
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active and removed_at is null
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin' or public.my_role() = any(public.perm_roles('manager', array['admin','gestora'])), false)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

-- quem acompanha os saldos das contas de anúncios
create or replace function public.is_ads_team() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin' or public.my_role() = any(public.perm_roles('ads', array['admin','trafego'])), false)
$$;

-- quem enxerga e move o fluxo de conteúdo
create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin' or public.my_role() = any(public.perm_roles('reviewer', array['admin','gestora','social_media'])), false)
$$;

-- quem gera e vê os relatórios (o admin libera por função em Configurações → Permissões)
create or replace function public.can_reports() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin' or public.my_role() = any(public.perm_roles('reports', array['admin','gestora','social_media','trafego'])), false)
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() <> 'pendente', false)
$$;

-- Cria o perfil automaticamente quando um usuário é criado.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Impede que um funcionário comum mude o próprio cargo ou estrelas.
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_manager() and not public.bypass() then
    new.role   := old.role;
    new.stars  := old.stars;
    new.active := old.active;
    new.email  := old.email;
  end if;
  return new;
end $$;

drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles
  for each row execute function public.protect_profile();

-- Regras de tarefa
create or replace function public.task_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.root_id is null then new.root_id := new.id; end if;
  if public.bypass() then return new; end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.stage := 'a_fazer';
    if auth.uid() is not null and not public.is_manager() then
      new.assigned_to := auth.uid();
    end if;
  end if;

  -- administrador, gestão e social media (equipe de revisão) editam qualquer tarefa por completo
  if tg_op = 'UPDATE' and auth.uid() is not null and not public.is_manager() and not public.is_reviewer() then
    -- o responsável edita o conteúdo da própria tarefa (título, detalhes, prioridade, cliente, publicação);
    -- datas, responsável e etapa continuam com a gestão
    new.task_date := old.task_date;
    new.due_date := old.due_date; new.assigned_to := old.assigned_to;
    new.created_by := old.created_by; new.reviewer_id := old.reviewer_id;
    new.stage := old.stage; new.review_note := old.review_note; new.root_id := old.root_id;
    new.scheduled_at := old.scheduled_at; new.scheduled_by := old.scheduled_by;
    new.publish_status := old.publish_status; new.publish_error := old.publish_error;
    new.ig_container_id := old.ig_container_id; new.ig_media_id := old.ig_media_id;
    new.ig_permalink := old.ig_permalink; new.published_at := old.published_at;
  end if;

  return new;
end $$;

drop trigger if exists task_rules on public.tasks;
create trigger task_rules before insert or update on public.tasks
  for each row execute function public.task_rules();

-- O status do dia acompanha a etapa do Kanban (não é mais marcado à mão):
--   Revisão interna em diante = Finalizada · Em produção e Em alteração = Incompleta · A fazer = Não realizada
create or replace function public.task_status_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.status := case
    when new.stage in ('revisao_interna','revisao_cliente','agendamento','concluido') then 'finalizada'
    when new.stage in ('em_producao','em_alteracao') then 'incompleta'
    else 'nao_realizada' end;
  if new.status = 'finalizada' then
    if tg_op = 'INSERT' or old.status is distinct from 'finalizada' or new.completed_at is null then
      new.completed_at := coalesce(case when tg_op = 'UPDATE' and old.status = 'finalizada' then old.completed_at end, now());
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;

drop trigger if exists task_status_sync on public.tasks;
create trigger task_status_sync before insert or update on public.tasks
  for each row execute function public.task_status_sync();

-- tarefas que já estavam finalizadas antes do fluxo existir entram na revisão interna
update public.tasks set stage = 'revisao_interna' where stage = 'a_fazer' and status = 'finalizada';

-- ---------- Fluxo de conteúdo: aprovar / pedir alteração / mover -------
-- p_action: 'aprovar' (avança uma etapa) | 'alterar' (volta para quem fez) | 'mover' (vai para p_stage)
create or replace function public.review_task(p_id uuid, p_action text, p_note text default '', p_stage text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks; nxt text; d date := public.today_br();
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  perform set_config('app.bypass', 'on', true);
  select * into t from public.tasks where id = p_id;
  if not found then raise exception 'Tarefa não encontrada'; end if;
  -- quem revisa primeiro passa a ser o responsável da peça nas etapas de revisão em diante
  if t.reviewer_id is null then
    update public.tasks set reviewer_id = auth.uid() where root_id = t.root_id;
    t.reviewer_id := auth.uid();
  end if;

  if p_action = 'alterar' then
    perform public._request_change(t.id, p_note, auth.uid());
    return;
  end if;

  if p_action = 'aprovar' then
    nxt := case t.stage when 'revisao_interna' then 'revisao_cliente'
                        when 'revisao_cliente' then 'agendamento'
                        when 'agendamento'     then 'concluido' else null end;
    if nxt is null then raise exception 'Esta etapa não pode ser aprovada'; end if;
    -- trava contra clique duplo: a peça acabou de ir para o cliente e não pode ser aprovada em seguida
    if t.stage = 'revisao_cliente' and t.stage_at > now() - interval '20 seconds' then
      raise exception 'Esta peça acabou de ser enviada ao cliente. Atualize a tela antes de aprovar de novo.';
    end if;
  elsif p_action = 'mover' then
    -- pode mover para qualquer etapa
    if p_stage not in ('a_fazer','em_producao','em_alteracao','revisao_interna','revisao_cliente','agendamento','concluido') then
      raise exception 'Etapa inválida';
    end if;
    if p_stage = 'em_alteracao' then
      perform public._request_change(t.id, p_note, auth.uid());
      return;
    end if;
    -- voltou para a produção: a peça volta a ficar "a marcar" para o responsável hoje
    if p_stage in ('a_fazer','em_producao') and t.stage not in ('a_fazer','em_producao') then
      if t.task_date = d then
        update public.tasks set stage = p_stage, stage_at = now(),
               status = case when status in ('finalizada','em_alteracao') then 'pendente' else status end,
               completed_at = null
         where id = t.id;
      else
        insert into public.tasks (title, description, priority, task_date, due_date, assigned_to, created_by,
                                  status, justification, client_id, stage, root_id, review_note, stage_at,
                                  post_at, caption, post_format)
        values (t.title, t.description, t.priority, d, greatest(t.due_date, d), t.assigned_to, coalesce(auth.uid(), t.created_by),
                'pendente', '', t.client_id, p_stage, t.root_id, t.review_note, now(),
                t.post_at, t.caption, t.post_format);
      end if;
      return;
    end if;
    nxt := p_stage;
  else
    raise exception 'Ação inválida';
  end if;
  update public.tasks set stage = nxt, stage_at = now(),
         review_note = case when coalesce(p_note,'') <> '' then p_note else review_note end
   where id = t.id;
end $$;

-- Iniciar / pausar a produção (o responsável ou a equipe de revisão): A fazer <-> Em produção
create or replace function public.start_task(p_id uuid, p_start boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id;
  if not found then raise exception 'Tarefa não encontrada'; end if;
  if t.assigned_to is distinct from auth.uid() and not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  if t.stage not in ('a_fazer','em_producao') then raise exception 'Essa peça já saiu da produção'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.tasks set stage = case when p_start then 'em_producao' else 'a_fazer' end, stage_at = now()
   where id = t.id;
end $$;
grant execute on function public.start_task(uuid, boolean) to authenticated;

-- Confirmação do agendamento (social media, gestora ou admin), na etapa Agendamento
create or replace function public.confirm_schedule(p_id uuid, p_post_at timestamptz, p_caption text, p_format text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  select * into t from public.tasks where id = p_id;
  if t.stage <> 'agendamento' then raise exception 'A tarefa precisa estar em Agendamento'; end if;
  if p_post_at is null then raise exception 'Informe a data e a hora da postagem'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.tasks set post_at = p_post_at, caption = coalesce(p_caption, ''), post_format = nullif(p_format, ''),
         scheduled_at = now(), scheduled_by = auth.uid(),
         publish_status = case when exists (select 1 from public.clients c where c.id = t.client_id and c.ig_user_id is not null)
                               then 'fila' else null end,
         publish_error = '', ig_container_id = null
   where root_id = t.root_id;
end $$;

-- publicar agora / tentar de novo (equipe de revisão)
create or replace function public.publish_now(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  select * into t from public.tasks where id = p_id;
  if t.stage <> 'agendamento' or t.scheduled_at is null then raise exception 'Confirme o agendamento antes'; end if;
  if not exists (select 1 from public.clients c where c.id = t.client_id and c.ig_user_id is not null) then
    raise exception 'Este cliente ainda não tem Instagram vinculado (Equipe → Clientes)';
  end if;
  if t.publish_status in ('publicando','publicado') then raise exception 'Este post já está sendo publicado'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.tasks set post_at = least(coalesce(post_at, now()), now()), publish_status = 'fila', publish_error = '', ig_container_id = null
   where root_id = t.root_id;
end $$;

create or replace function public.unconfirm_schedule(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  select * into t from public.tasks where id = p_id;
  perform set_config('app.bypass', 'on', true);
  if t.publish_status in ('publicando','publicado') then raise exception 'Este post já foi publicado'; end if;
  update public.tasks set scheduled_at = null, scheduled_by = null, publish_status = null, publish_error = '', ig_container_id = null
   where root_id = t.root_id;
end $$;

-- Fluxo: a versão mais recente de cada peça
-- ordem dos cartões dentro de cada etapa do quadro (arrastar para reordenar)
alter table public.tasks add column if not exists board_pos double precision;
-- quem cuida da peça a partir da revisão interna (social media, gestão ou admin). Vazio = equipe de revisão toda.
alter table public.tasks add column if not exists reviewer_id uuid references public.profiles(id) on delete set null;
create or replace view public.pipeline with (security_invoker = true) as
  select distinct on (root_id) * from public.tasks order by root_id, created_at desc;

-- ---------- Virada de dia: estrelas + tarefas que passam para hoje ------
-- roda uma vez por dia (o primeiro login do dia faz a virada; os outros só conferem e saem na hora)
create table if not exists public.rollover_log (day date primary key, ran_at timestamptz not null default now());
alter table public.rollover_log enable row level security;
create index if not exists tasks_stage_at on public.tasks (stage_at desc);

create or replace function public.daily_rollover() returns void
language plpgsql security definer set search_path = public as $$
declare t date := public.today_br();
begin
  if exists (select 1 from public.rollover_log where day = t) then return; end if;
  insert into public.rollover_log (day) values (t) on conflict (day) do nothing;
  if not found then return; end if;
  perform set_config('app.bypass', 'on', true);
  perform set_config('app.via', 'virada', true);
  -- 1) tarefas de dias anteriores que ficaram sem marcar viram "não realizada"
  update public.tasks
     set status = 'nao_realizada',
         justification = case when justification = '' then 'Não foi marcada no dia.' else justification end
   where task_date < t and status = 'pendente';

  -- 2) estrelas automáticas: dia perfeito = todas as tarefas do dia enviadas para a revisão até o prazo.
  --    Entram no mesmo histórico das estrelas por mérito (dadas pelo administrador).
  with novos as (
    insert into public.star_days (user_id, day, earned)
    select assigned_to, task_date,
           bool_and(status = 'finalizada'
                    and (completed_at at time zone 'America/Sao_Paulo')::date <= due_date)
      from public.tasks
     where task_date < t and assigned_to is not null
     group by assigned_to, task_date
    on conflict (user_id, day) do nothing
    returning user_id, day, earned
  ), ganhos as (
    insert into public.star_awards (user_id, stars, reason, created_at)
    select n.user_id, 1, 'Dia perfeito', (n.day::timestamp + interval '18 hours') at time zone 'America/Sao_Paulo'
      from novos n join public.profiles p on p.id = n.user_id
     where n.earned
    returning user_id, created_at
  )
  insert into public.task_notifications (user_id, stage, title, body, dedup)
  select g.user_id, 'estrela', '⭐ Dia perfeito: +1 estrela!', 'Você entregou todas as demandas do dia dentro do prazo.',
         'dia:' || g.user_id || ':' || to_char(g.created_at, 'YYYYMMDD')
    from ganhos g
  on conflict (dedup) do nothing;

  update public.profiles p
     set stars = greatest(coalesce((select sum(a.stars) from public.star_awards a where a.user_id = p.id), 0), 0)
   where p.stars is distinct from greatest(coalesce((select sum(a.stars) from public.star_awards a where a.user_id = p.id), 0), 0);

  -- 3) incompleta / não realizada / em alteração passam para hoje com o mesmo status
  insert into public.tasks (title, description, priority, task_date, due_date, assigned_to, created_by,
                            status, justification, carried_from, client_id, stage, root_id, review_note, stage_at,
                            post_at, caption, post_format)
  select o.title, o.description, o.priority, t, o.due_date, o.assigned_to, o.created_by,
         o.status, o.justification, o.id, o.client_id, o.stage, o.root_id, o.review_note, o.stage_at,
         o.post_at, o.caption, o.post_format
    from public.tasks o
   where o.task_date < t
     and o.status in ('incompleta','nao_realizada','em_alteracao')
     and not exists (select 1 from public.tasks n where n.carried_from = o.id);
end $$;

-- Cadastro de funcionário (admin/gestora)
create or replace function public.set_member(p_id uuid, p_name text, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Sem permissão'; end if;
  -- só o administrador cria outro administrador ou mexe em um administrador
  if not public.is_admin() and (p_role = 'admin' or (select role from public.profiles where id = p_id) = 'admin') then
    raise exception 'Só o administrador pode alterar administradores';
  end if;
  if p_id = auth.uid() and p_role <> 'admin' and public.is_admin()
     and (select count(*) from public.profiles where role = 'admin' and active and removed_at is null) <= 1 then
    raise exception 'Você é o único administrador. Defina outro administrador antes de trocar sua função.';
  end if;
  update public.profiles set name = p_name, role = p_role where id = p_id;
end $$;

-- salvar as configurações (só o admin)
create or replace function public.save_settings(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  if not public.is_admin() then raise exception 'Só o administrador altera as configurações'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'Configuração inválida'; end if;
  update public.app_settings set data = p_data, updated_at = now(), updated_by = auth.uid() where id = 1 returning data into d;
  return d;
end $$;



-- ---------- Automações do Instagram (comentário/Direct → conversa automática) ----------
create table if not exists public.automations (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients(id) on delete cascade,
  name        text not null check (length(name) between 1 and 120),
  active      boolean not null default false,
  trigger     jsonb not null default '{}'::jsonb,
  flow        jsonb not null default '{"nodes":[]}'::jsonb,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists automations_client on public.automations (client_id);
create table if not exists public.automation_runs (
  id            uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.automations(id) on delete cascade,
  client_id     uuid references public.clients(id) on delete cascade,
  igsid         text not null,
  username      text,
  source        text not null default 'comentario' check (source in ('comentario','direct','botao')),
  comment_id    text,
  media_id      text,
  status        text not null default 'ativo' check (status in ('ativo','aguardando','concluido','humano','erro')),
  node_id       text,
  data          jsonb not null default '{}'::jsonb,
  tags          text[] not null default '{}',
  is_lead       boolean not null default false,
  sold          boolean not null default false,
  sale_value    numeric(12,2),
  first_dm_at   timestamptz,
  wait_until    timestamptz,
  last_user_at  timestamptz,
  started_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists automation_runs_auto on public.automation_runs (automation_id, started_at desc);
create index if not exists automation_runs_user on public.automation_runs (client_id, igsid, status);
create table if not exists public.automation_events (
  id            uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.automations(id) on delete cascade,
  run_id        uuid references public.automation_runs(id) on delete cascade,
  kind          text not null check (kind in ('interacao','gatilho','dm','resposta','botao','lead','humano','erro','venda')),
  detail        text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists automation_events_auto on public.automation_events (automation_id, created_at);

-- automação criada junto com o post: quando o CRM publica, ela passa a valer só para aquele post e liga sozinha
create or replace function public.link_post_automation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ig_media_id is not null and new.ig_media_id is distinct from old.ig_media_id then
    update public.automations a
       set trigger = jsonb_set(a.trigger, '{posts}', to_jsonb(array[new.ig_media_id])),
           active = case when coalesce((a.trigger->>'activate_on_publish')::boolean, true) then true else a.active end,
           updated_at = now()
     where a.trigger->>'task_root' = coalesce(new.root_id, new.id)::text;
  end if;
  return new;
end $$;
drop trigger if exists link_post_automation on public.tasks;
create trigger link_post_automation after update of ig_media_id on public.tasks
  for each row execute function public.link_post_automation();

-- ---------- Google (Agenda/Meet e Drive): conexão de cada pessoa ----------
-- os tokens ficam só no servidor (a função google-auth lê com a chave de serviço); ninguém lê pelo CRM
create table if not exists public.google_tokens (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  email         text,
  refresh_token text not null,
  scope         text not null default '',
  connected_at  timestamptz not null default now()
);
alter table public.clients add column if not exists drive_folder_id text;
alter table public.clients add column if not exists drive_folder_url text;
-- uma conta Google da agência para todos (o admin conecta uma vez)
create table if not exists public.google_agency (
  id            int primary key default 1 check (id = 1),
  email         text,
  refresh_token text not null,
  scope         text not null default '',
  connected_by  uuid references public.profiles(id) on delete set null,
  connected_at  timestamptz not null default now()
);
drop function if exists public.google_status();
create or replace function public.google_status() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('connected', exists (select 1 from public.google_agency where id = 1),
                           'email', (select email from public.google_agency where id = 1),
                           'drive', coalesce((select scope like '%drive.readonly%' from public.google_agency where id = 1), false))
  where public.is_member()
$$;
create or replace function public.google_disconnect() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o administrador desconecta o Google da agência'; end if;
  delete from public.google_agency where id = 1;
end $$;

-- ---------- Onboarding: modelos, formulários com link temporário e checklists ----------
create table if not exists public.onboarding_templates (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(name) between 1 and 120),
  description  text not null default '',
  steps        jsonb not null default '[]'::jsonb,
  consent_text text not null default '',
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create table if not exists public.onboarding_forms (
  id            uuid primary key default gen_random_uuid(),
  template_id   uuid references public.onboarding_templates(id) on delete set null,
  client_id     uuid references public.clients(id) on delete cascade,
  name          text not null,
  steps         jsonb not null,
  consent_text  text not null default '',
  token         text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  expires_at    timestamptz not null default now() + interval '7 days',
  status        text not null default 'aberto' check (status in ('aberto','concluido')),
  answers       jsonb not null default '{}'::jsonb,
  current_step  int not null default 0,
  consent_name  text,
  consent_at    timestamptz,
  submitted_at  timestamptz,
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists onboarding_forms_client on public.onboarding_forms (client_id, created_at desc);
-- o mesmo formulário serve para pesquisas de satisfação
alter table public.onboarding_templates add column if not exists kind text not null default 'onboarding';
alter table public.onboarding_forms     add column if not exists kind text not null default 'onboarding';
create table if not exists public.onboarding_checklists (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('cliente','funcionario')),
  client_id   uuid references public.clients(id) on delete cascade,
  profile_id  uuid references public.profiles(id) on delete cascade,
  items       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (kind, client_id, profile_id)
);

create or replace function public.onboarding_token_ok(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.onboarding_forms f where f.token = p_token and f.status = 'aberto' and f.expires_at > now())
$$;

-- equipe: criar o link do onboarding de um cliente a partir de um modelo
create or replace function public.new_onboarding_form(p_template uuid, p_client uuid, p_days int default 7) returns json
language plpgsql security definer set search_path = public as $$
declare tpl public.onboarding_templates; f public.onboarding_forms;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  select * into tpl from public.onboarding_templates where id = p_template;
  if tpl.id is null then raise exception 'Modelo não encontrado'; end if;
  insert into public.onboarding_forms (template_id, client_id, name, steps, consent_text, kind, expires_at)
    values (tpl.id, p_client, tpl.name, tpl.steps, tpl.consent_text, tpl.kind, now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 60))))
    returning * into f;
  return json_build_object('id', f.id, 'token', f.token, 'expires_at', f.expires_at);
end $$;

-- equipe: gerar um novo link para um formulário (as respostas já dadas continuam salvas)
create or replace function public.renew_onboarding_form(p_id uuid, p_days int default 7) returns json
language plpgsql security definer set search_path = public as $$
declare f public.onboarding_forms;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  update public.onboarding_forms
     set token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
         expires_at = now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 60))),
         status = 'aberto', updated_at = now()
   where id = p_id returning * into f;
  if f.id is null then raise exception 'Formulário não encontrado'; end if;
  return json_build_object('id', f.id, 'token', f.token, 'expires_at', f.expires_at);
end $$;

-- PÚBLICO (cliente sem login): abrir o onboarding
create or replace function public.get_onboarding(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare f public.onboarding_forms; c public.clients; co jsonb;
begin
  select * into f from public.onboarding_forms where token = p_token;
  if f.id is null then return json_build_object('state', 'invalido'); end if;
  select * into c from public.clients where id = f.client_id;
  select data->'company' into co from public.app_settings where id = 1;
  return json_build_object(
    'state', case when f.status = 'concluido' then 'concluido' when f.expires_at <= now() then 'expirado' else 'aberto' end,
    'name', f.name, 'kind', f.kind, 'steps', f.steps, 'consent_text', f.consent_text, 'answers', f.answers, 'current_step', f.current_step,
    'expires_at', f.expires_at, 'client', json_build_object('name', c.name, 'logo_url', c.logo_url),
    'company', coalesce(co, '{}'::jsonb));
end $$;

-- PÚBLICO: salvar respostas (a cada etapa) e finalizar com o aceite
create or replace function public.save_onboarding(p_token text, p_answers jsonb, p_step int, p_finish boolean default false, p_consent_name text default null) returns json
language plpgsql security definer set search_path = public as $$
declare f public.onboarding_forms;
begin
  select * into f from public.onboarding_forms where token = p_token for update;
  if f.id is null then raise exception 'Link não encontrado'; end if;
  if f.status = 'concluido' then raise exception 'Este onboarding já foi finalizado'; end if;
  if f.expires_at <= now() then raise exception 'Este link expirou'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' or length(p_answers::text) > 200000 then raise exception 'Respostas inválidas'; end if;
  if p_finish and coalesce(trim(f.consent_text), '') <> '' and coalesce(trim(p_consent_name), '') = '' then raise exception 'Escreva seu nome para concordar com o uso das informações'; end if;
  update public.onboarding_forms set
    answers = f.answers || coalesce(p_answers, '{}'::jsonb),
    current_step = greatest(f.current_step, coalesce(p_step, 0)),
    status = case when p_finish then 'concluido' else 'aberto' end,
    consent_name = case when p_finish then nullif(left(trim(coalesce(p_consent_name, '')), 120), '') else consent_name end,
    consent_at = case when p_finish then now() else consent_at end,
    submitted_at = case when p_finish then now() else submitted_at end,
    updated_at = now()
  where id = f.id;
  return json_build_object('ok', true, 'finished', p_finish);
end $$;

-- ---------- Checklist de cada tarefa ----------
create table if not exists public.task_checklist (
  id         uuid primary key default gen_random_uuid(),
  root_id    uuid not null,
  text       text not null check (length(text) between 1 and 300),
  done       boolean not null default false,
  done_by    uuid references public.profiles(id) on delete set null,
  position   int not null default 0,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists task_checklist_root on public.task_checklist (root_id, position);

-- ---------- Agenda: reuniões, gravações e compromissos ----------
create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 200),
  kind        text not null default 'reuniao' check (kind in ('reuniao','gravacao','entrega','evento','outro')),
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  all_day     boolean not null default false,
  client_id   uuid references public.clients(id) on delete set null,
  location    text not null default '',
  description text not null default '',
  meet_url    text,
  google_event_id text,
  attendees   uuid[] not null default '{}',
  private     boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists events_start on public.events (starts_at);

-- ---------- Jeremias IA: conversas de cada pessoa com o agente da sua função ----------
create table if not exists public.ai_chats (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  agent      text not null check (agent ~ '^[a-z][a-z0-9_]{1,39}$'),
  title      text not null default 'Nova conversa',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_chats_user on public.ai_chats (user_id, updated_at desc);
create table if not exists public.ai_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.ai_chats(id) on delete cascade,
  role       text not null check (role in ('user','model')),
  content    text not null check (length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_chat on public.ai_messages (chat_id, created_at);
alter table public.ai_messages add column if not exists attachments jsonb not null default '[]'::jsonb;

-- ---------- Comentários da tarefa (equipe e cliente) ----------------------
create table if not exists public.task_comments (
  id          uuid primary key default gen_random_uuid(),
  root_id     uuid not null,
  user_id     uuid references public.profiles(id) on delete set null default auth.uid(),
  author_name text not null default '',
  body        text not null check (length(body) between 1 and 4000),
  from_client boolean not null default false,
  kind        text not null default 'comentario' check (kind in ('comentario','alteracao','aprovacao')),
  created_at  timestamptz not null default now()
);
create index if not exists task_comments_root on public.task_comments (root_id, created_at);

-- ---------- Excluir a peça inteira (todas as cópias de dias) -------------
create or replace function public.delete_task(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id;
  if not found then return; end if;
  if not (public.is_manager() or exists (select 1 from public.tasks x where x.root_id = t.root_id and x.created_by = auth.uid())) then
    raise exception 'Sem permissão';
  end if;
  perform set_config('app.bypass', 'on', true);
  delete from public.task_attachments where root_id = t.root_id;
  delete from public.approval_links  where root_id = t.root_id;
  delete from public.task_comments   where root_id = t.root_id;
  delete from public.tasks           where root_id = t.root_id;
end $$;

-- ---------- Aprovação do cliente: links temporários ---------------------
create table if not exists public.approval_links (
  token      text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  root_id    uuid not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz,
  decision   text check (decision in ('aprovado','alteracao')),
  note       text not null default ''
);
create index if not exists approval_links_root on public.approval_links (root_id, created_at desc);

-- versão mais recente da peça
create or replace function public.latest_task(p_root uuid) returns public.tasks
language sql stable security definer set search_path = public as $$
  select * from public.tasks where root_id = p_root order by created_at desc limit 1
$$;

-- pedido de alteração (usado pela revisão interna e pelo cliente)
create or replace function public._request_change(p_id uuid, p_note text, p_by uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks; d date := public.today_br();
begin
  perform set_config('app.bypass', 'on', true);
  select * into t from public.tasks where id = p_id;
  if p_by is not null and coalesce(p_note, '') <> '' then
    insert into public.task_comments (root_id, user_id, author_name, body, kind)
    values (t.root_id, p_by, coalesce((select name from public.profiles where id = p_by), ''), p_note, 'alteracao');
  end if;
  -- mesma data: a própria tarefa volta para alteração; de outro dia: nasce a cópia de hoje (o histórico do dia antigo fica como está)
  if t.task_date = d then
    update public.tasks set stage = 'em_alteracao', review_note = coalesce(p_note,''),
           stage_at = now() where id = t.id;
  else
    insert into public.tasks (title, description, priority, task_date, due_date, assigned_to, created_by,
                              status, justification, client_id, stage, root_id, review_note, stage_at,
                              post_at, caption, post_format)
    values (t.title, t.description, t.priority, d, greatest(t.due_date, d), t.assigned_to, coalesce(p_by, t.created_by),
            'em_alteracao', '', t.client_id, 'em_alteracao', t.root_id, coalesce(p_note,''), now(),
            t.post_at, t.caption, t.post_format);
  end if;
end $$;

-- cria um link novo (e encerra os anteriores da mesma peça)
create or replace function public._new_approval_link(p_root uuid, p_by uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  update public.approval_links set expires_at = least(expires_at, now())
   where root_id = p_root and used_at is null and expires_at > now();
  insert into public.approval_links (root_id, created_by) values (p_root, p_by) returning token into tok;
  return tok;
end $$;

-- ao entrar em "Revisão do cliente", o link é criado sozinho
create or replace function public.on_stage_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage = 'revisao_cliente' and (tg_op = 'INSERT' or old.stage is distinct from 'revisao_cliente') then
    perform public._new_approval_link(new.root_id, auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists on_stage_change on public.tasks;
create trigger on_stage_change after insert or update of stage on public.tasks
  for each row execute function public.on_stage_change();

-- equipe: gerar um link novo manualmente
create or replace function public.new_approval_link(p_task uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  if not public.is_reviewer() then raise exception 'Sem permissão'; end if;
  select * into t from public.tasks where id = p_task;
  if t.stage <> 'revisao_cliente' then raise exception 'A tarefa precisa estar em Revisão do cliente'; end if;
  return public._new_approval_link(t.root_id, auth.uid());
end $$;

-- link válido? (aberto, dentro do prazo e a peça ainda em Revisão do cliente)
create or replace function public.approval_token_ok(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.approval_links l
                  where l.token = p_token and l.used_at is null and l.expires_at > now()
                    and (public.latest_task(l.root_id)).stage = 'revisao_cliente')
$$;

-- PÚBLICO (cliente sem login): ver o conteúdo do link
create or replace function public.get_approval(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare l public.approval_links; t public.tasks; c public.clients; st text;
begin
  select * into l from public.approval_links where token = p_token;
  if not found then return json_build_object('state', 'invalido'); end if;
  t := public.latest_task(l.root_id);
  select * into c from public.clients where id = t.client_id;
  st := case when l.used_at is not null then 'respondido'
             when l.expires_at <= now() then 'expirado'
             when t.stage <> 'revisao_cliente' then 'encerrado'
             else 'aberto' end;
  return json_build_object(
    'state', st, 'decision', l.decision, 'expires_at', l.expires_at,
    'title', t.title, 'description', t.description, 'due_date', t.due_date,
    'post_at', t.post_at, 'caption', t.caption, 'post_format', t.post_format, 'instagram', c.instagram,
    'client', json_build_object('name', coalesce(c.name, ''), 'logo_url', c.logo_url),
    'files', coalesce((select json_agg(json_build_object('kind', a.kind, 'name', a.name, 'url', a.url, 'path', a.path) order by a.created_at)
                         from public.task_attachments a where a.root_id = l.root_id and a.name not like 'Cliente – %'), '[]'::json));
end $$;

-- PÚBLICO: resposta do cliente
create or replace function public.submit_approval(p_token text, p_decision text, p_note text default '', p_files json default '[]')
returns json language plpgsql security definer set search_path = public as $$
declare l public.approval_links; t public.tasks; f json;
begin
  if not public.approval_token_ok(p_token) then raise exception 'Este link não está mais disponível.'; end if;
  if p_decision not in ('aprovado','alteracao') then raise exception 'Resposta inválida'; end if;
  if p_decision = 'alteracao' and coalesce(trim(p_note), '') = '' then raise exception 'Descreva a alteração.'; end if;
  select * into l from public.approval_links where token = p_token for update;
  t := public.latest_task(l.root_id);
  perform set_config('app.bypass', 'on', true);
  update public.approval_links set used_at = now(), decision = p_decision, note = coalesce(p_note, '') where token = p_token;
  for f in select * from json_array_elements(coalesce(p_files, '[]'::json)) loop
    if (f->>'path') like 'cliente/' || p_token || '/%' then
      insert into public.task_attachments (root_id, kind, path, name, created_by)
      values (l.root_id, 'file', f->>'path', 'Cliente – ' || coalesce(f->>'name', 'arquivo'), null);
    end if;
  end loop;
  insert into public.task_comments (root_id, user_id, author_name, body, from_client, kind)
  values (l.root_id, null, coalesce((select c.name from public.clients c where c.id = t.client_id), 'Cliente'),
          case when p_decision = 'aprovado' then 'Aprovou o conteúdo pelo link de aprovação.' else trim(p_note) end,
          true, case when p_decision = 'aprovado' then 'aprovacao' else 'alteracao' end);
  perform set_config('app.via', 'cliente', true);
  if p_decision = 'aprovado' then
    update public.tasks set stage = 'agendamento', stage_at = now() where id = t.id;
  else
    perform public._request_change(t.id, 'Cliente: ' || trim(p_note), null);
  end if;
  return json_build_object('ok', true);
end $$;


-- ---------- Agendamento automático ----------------------------------------
-- Ao entrar em "Agendamento" com data/hora de postagem preenchida, já fica agendado
-- (e na fila do Instagram, se o cliente tiver a conta vinculada). "Publicar agora" continua valendo.
create or replace function public.auto_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage = 'agendamento' and old.stage is distinct from 'agendamento'
     and new.scheduled_at is null and new.post_at is not null then
    new.scheduled_at := now();
    new.scheduled_by := coalesce(auth.uid(), new.created_by);
    new.publish_status := case when exists (select 1 from public.clients c
                                             where c.id = new.client_id and c.ig_user_id is not null and c.removed_at is null)
                               then 'fila' else null end;
    new.publish_error := '';
    new.ig_container_id := null;
  end if;
  return new;
end $$;
drop trigger if exists auto_schedule on public.tasks;
create trigger auto_schedule before update of stage on public.tasks
  for each row execute function public.auto_schedule();

-- ---------- Remover pessoa da equipe (mantém o histórico) -----------------
create or replace function public.remove_member(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Sem permissão'; end if;
  if p_id = auth.uid() then raise exception 'Você não pode remover a si mesmo'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.profiles set active = false, removed_at = now() where id = p_id;
end $$;

-- ---------- Planos dos clientes (só administrador) ------------------------
create table if not exists public.client_plans (
  client_id   uuid primary key references public.clients(id) on delete cascade,
  plan_type   text not null default 'recorrente' check (plan_type in ('recorrente','avulso')),
  plan_name   text not null default '',
  plan_value  numeric(12,2) not null default 0,
  billing_day int not null default 10 check (billing_day between 1 and 31),
  start_date  date not null default (now() at time zone 'America/Sao_Paulo')::date,
  end_date    date,
  updated_at  timestamptz not null default now()
);

-- ---------- Financeiro (só administrador) ---------------------------------
create table if not exists public.finance_entries (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('receita','custo')),
  source      text not null default 'manual' check (source in ('plano','avulso','manual')),
  client_id   uuid references public.clients(id) on delete set null,
  competence  date,
  description text not null default '',
  category    text not null default '',
  amount      numeric(12,2) not null check (amount >= 0),
  due_date    date not null default (now() at time zone 'America/Sao_Paulo')::date,
  paid_at     date,
  status      text not null default 'pendente' check (status in ('pendente','pago','cancelado')),
  notes       text not null default '',
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists finance_plano_unico on public.finance_entries (client_id, competence) where source = 'plano';
create index if not exists finance_due on public.finance_entries (due_date);

-- gera as cobranças mensais dos planos recorrentes (até o mês atual). Seguro rodar várias vezes.
create or replace function public.finance_sync() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; m date; cur date := date_trunc('month', public.today_br())::date; p record;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  for p in select cp.*, c.name from public.client_plans cp join public.clients c on c.id = cp.client_id
            where cp.plan_type = 'recorrente' and cp.plan_value > 0 and c.removed_at is null loop
    m := greatest(date_trunc('month', p.start_date)::date, (cur - interval '11 months')::date);
    while m <= cur and (p.end_date is null or m <= p.end_date) loop
      insert into public.finance_entries (kind, source, client_id, competence, description, category, amount, due_date)
      values ('receita', 'plano', p.client_id, m, coalesce(nullif(p.plan_name, ''), 'Plano mensal') || ' · ' || p.name, 'Plano recorrente',
              p.plan_value, least(m + (p.billing_day - 1), (m + interval '1 month - 1 day')::date))
      on conflict (client_id, competence) where source = 'plano' do nothing;
      if found then n := n + 1; end if;
      m := (m + interval '1 month')::date;
    end loop;
  end loop;
  return n;
end $$;

-- ---------- Metas da empresa (todos veem o progresso) ---------------------
create table if not exists public.goals (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '',
  metric      text not null check (metric in ('faturamento','clientes')),
  period      text not null check (period in ('mes','trimestre','semestre','ano')),
  start_date  date not null,
  end_date    date not null,
  target      numeric(14,2) not null check (target > 0),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create or replace function public.goals_progress() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.end_date, x.metric), '[]'::json) from (
    select g.id, g.title, g.metric, g.period, g.start_date, g.end_date, g.target,
      case g.metric
        when 'faturamento' then (select coalesce(sum(f.amount), 0) from public.finance_entries f
                                  where f.kind = 'receita' and f.status = 'pago' and f.paid_at between g.start_date and g.end_date)
        else (select count(*) from public.client_plans cp join public.clients c on c.id = cp.client_id
               where cp.plan_type = 'recorrente' and c.removed_at is null and c.active
                 and cp.start_date <= g.end_date and (cp.end_date is null or cp.end_date >= least(g.end_date, public.today_br())))
      end as current
    from public.goals g
    where public.is_member() and g.end_date >= public.today_br() - 31
  ) x
$$;

-- ---------- Saldos das contas de anúncios ---------------------------------
create table if not exists public.ad_balances (
  client_id     uuid primary key references public.clients(id) on delete cascade,
  account_id    text not null,
  account_name  text not null default '',
  currency      text not null default 'BRL',
  kind          text not null default 'desconhecido' check (kind in ('prepago','cartao','desconhecido')),
  available     numeric(14,2),
  spend_cap     numeric(14,2),
  amount_spent  numeric(14,2),
  account_status int,
  low           boolean not null default false,
  error         text not null default '',
  checked_at    timestamptz not null default now()
);
create table if not exists public.ad_balance_history (
  id          bigint generated always as identity primary key,
  client_id   uuid not null references public.clients(id) on delete cascade,
  available   numeric(14,2),
  low         boolean not null default false,
  checked_at  timestamptz not null default now()
);
create index if not exists ad_balance_history_client on public.ad_balance_history (client_id, checked_at desc);

create or replace function public.set_ad_threshold(p_client uuid, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_ads_team() then raise exception 'Sem permissão'; end if;
  update public.clients set ad_alert_threshold = greatest(0, p_value) where id = p_client;
  update public.ad_balances b set low = (b.available is not null and b.available <= greatest(0, p_value)) where b.client_id = p_client;
end $$;


-- ---------- Relatório para o cliente: link temporário e avaliação --------
create table if not exists public.report_links (
  token      text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  report_id  uuid not null references public.reports(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists report_links_report on public.report_links (report_id, created_at desc);

create table if not exists public.report_feedback (
  id         uuid primary key default gen_random_uuid(),
  report_id  uuid not null unique references public.reports(id) on delete cascade,
  client_id  uuid references public.clients(id) on delete set null,
  stars      int not null check (stars between 1 and 5),
  comment    text not null default '' check (length(comment) <= 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists report_feedback_client on public.report_feedback (client_id, updated_at desc);

-- equipe: gera um link novo (encerra os anteriores do mesmo relatório)
create or replace function public.new_report_link(p_report uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  if not public.is_reviewer() and not public.can_reports() then raise exception 'Sem permissão'; end if;
  update public.report_links set expires_at = least(expires_at, now()) where report_id = p_report and expires_at > now();
  insert into public.report_links (report_id, created_by) values (p_report, auth.uid()) returning token into tok;
  return tok;
end $$;

-- PÚBLICO: o cliente abre o relatório pelo link
create or replace function public.get_report_share(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare l public.report_links; r public.reports; f public.report_feedback;
begin
  select * into l from public.report_links where token = p_token;
  if not found then return json_build_object('state', 'invalido'); end if;
  if l.expires_at <= now() then return json_build_object('state', 'expirado'); end if;
  select * into r from public.reports where id = l.report_id;
  if not found then return json_build_object('state', 'invalido'); end if;
  select * into f from public.report_feedback where report_id = r.id;
  return json_build_object('state', 'aberto', 'expires_at', l.expires_at, 'data', r.data,
    'feedback', case when f.id is null then null else json_build_object('stars', f.stars, 'comment', f.comment, 'updated_at', f.updated_at) end);
end $$;

-- PÚBLICO: o cliente dá estrelas e feedback (pode editar enquanto o link valer)
create or replace function public.submit_report_feedback(p_token text, p_stars int, p_comment text default '')
returns json language plpgsql security definer set search_path = public as $$
declare l public.report_links; r public.reports;
begin
  select * into l from public.report_links where token = p_token;
  if not found or l.expires_at <= now() then raise exception 'Este link não está mais disponível.'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Escolha de 1 a 5 estrelas.'; end if;
  select * into r from public.reports where id = l.report_id;
  insert into public.report_feedback (report_id, client_id, stars, comment)
  values (r.id, r.client_id, p_stars, left(coalesce(trim(p_comment), ''), 3000))
  on conflict (report_id) do update set stars = excluded.stars, comment = excluded.comment, updated_at = now();
  return json_build_object('ok', true);
end $$;

-- ---------- Segurança (RLS) ---------------------------------------------
alter table public.profiles         enable row level security;
alter table public.tasks            enable row level security;
alter table public.star_days        enable row level security;
alter table public.clients          enable row level security;
alter table public.task_attachments enable row level security;
alter table public.pulses           enable row level security;
alter table public.messages         enable row level security;
alter table public.app_settings     enable row level security;
alter table public.ai_chats         enable row level security;
alter table public.events           enable row level security;
alter table public.task_checklist   enable row level security;
alter table public.onboarding_templates  enable row level security;
alter table public.onboarding_forms      enable row level security;
alter table public.onboarding_checklists enable row level security;
alter table public.google_tokens    enable row level security;
alter table public.google_agency    enable row level security;
alter table public.automations      enable row level security;
alter table public.automation_runs  enable row level security;
alter table public.automation_events enable row level security;
alter table public.ai_messages      enable row level security;

drop policy if exists "perfis visiveis" on public.profiles;
create policy "perfis visiveis" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_member()));
drop policy if exists "editar perfil" on public.profiles;
create policy "editar perfil" on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_manager()))
  with check (id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "ver tarefas" on public.tasks;
create policy "ver tarefas" on public.tasks for select to authenticated
  using ((select public.is_reviewer()) or ((select public.is_member()) and assigned_to = (select auth.uid())));
drop policy if exists "criar tarefas" on public.tasks;
create policy "criar tarefas" on public.tasks for insert to authenticated
  with check ((select public.is_manager()) or ((select public.is_member()) and assigned_to = (select auth.uid())));
drop policy if exists "atualizar tarefas" on public.tasks;
create policy "atualizar tarefas" on public.tasks for update to authenticated
  using ((select public.is_manager()) or (select public.is_reviewer()) or assigned_to = (select auth.uid()))
  with check ((select public.is_manager()) or (select public.is_reviewer()) or assigned_to = (select auth.uid()));
drop policy if exists "apagar tarefas" on public.tasks;
create policy "apagar tarefas" on public.tasks for delete to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()));

drop policy if exists "ver estrelas" on public.star_days;
create policy "ver estrelas" on public.star_days for select to authenticated using ((select public.is_member()));

alter table public.client_plans       enable row level security;
alter table public.finance_entries    enable row level security;
alter table public.goals              enable row level security;
alter table public.ad_balances        enable row level security;
alter table public.ad_balance_history enable row level security;
drop policy if exists "planos: admin" on public.client_plans;
create policy "planos: admin" on public.client_plans for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "financeiro: admin" on public.finance_entries;
create policy "financeiro: admin" on public.finance_entries for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "metas: admin" on public.goals;
create policy "metas: admin" on public.goals for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "saldos: tráfego" on public.ad_balances;
create policy "saldos: tráfego" on public.ad_balances for select to authenticated using ((select public.is_ads_team()));
drop policy if exists "saldos historico: tráfego" on public.ad_balance_history;
create policy "saldos historico: tráfego" on public.ad_balance_history for select to authenticated using ((select public.is_ads_team()));

alter table public.task_comments enable row level security;
drop policy if exists "ver comentarios" on public.task_comments;
create policy "ver comentarios" on public.task_comments for select to authenticated
  using ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_comments.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "comentar" on public.task_comments;
create policy "comentar" on public.task_comments for insert to authenticated
  with check (user_id = (select auth.uid()) and not from_client and kind = 'comentario'
              and ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_comments.root_id and t.assigned_to = (select auth.uid()))));
drop policy if exists "apagar comentario" on public.task_comments;
create policy "apagar comentario" on public.task_comments for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_manager()));

alter table public.report_links    enable row level security;
alter table public.report_feedback enable row level security;
drop policy if exists "ver links de relatorio" on public.report_links;
create policy "ver links de relatorio" on public.report_links for select to authenticated using ((select public.is_reviewer()) or (select public.can_reports()));
drop policy if exists "ver avaliacoes" on public.report_feedback;
create policy "ver avaliacoes" on public.report_feedback for select to authenticated using ((select public.is_reviewer()) or (select public.can_reports()));
drop policy if exists "apagar avaliacoes" on public.report_feedback;
create policy "apagar avaliacoes" on public.report_feedback for delete to authenticated using ((select public.is_manager()));

alter table public.reports enable row level security;
drop policy if exists "ver relatorios" on public.reports;
create policy "ver relatorios" on public.reports for select to authenticated using ((select public.is_reviewer()) or (select public.can_reports()));
drop policy if exists "apagar relatorios" on public.reports;
create policy "apagar relatorios" on public.reports for delete to authenticated using ((select public.is_manager()));

alter table public.approval_links enable row level security;
drop policy if exists "ver links" on public.approval_links;
create policy "ver links" on public.approval_links for select to authenticated using ((select public.is_reviewer()));

drop policy if exists "ver clientes" on public.clients;
create policy "ver clientes" on public.clients for select to authenticated using ((select public.is_member()));
drop policy if exists "gerir clientes" on public.clients;
drop policy if exists "criar clientes" on public.clients;
create policy "criar clientes" on public.clients for insert to authenticated with check ((select public.is_member()));
drop policy if exists "editar clientes" on public.clients;
create policy "editar clientes" on public.clients for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));

-- anexos: quem vê a peça vê os anexos
-- onboarding: modelos e formulários para a equipe de produção/gestão; checklists para gestão
drop policy if exists "onb modelos: ver" on public.onboarding_templates;
create policy "onb modelos: ver" on public.onboarding_templates for select to authenticated using ((select public.is_member()));
drop policy if exists "onb modelos: gerir" on public.onboarding_templates;
create policy "onb modelos: gerir" on public.onboarding_templates for all to authenticated using ((select public.is_reviewer())) with check ((select public.is_reviewer()));
drop policy if exists "onb forms: ver" on public.onboarding_forms;
create policy "onb forms: ver" on public.onboarding_forms for select to authenticated using ((select public.is_reviewer()));
drop policy if exists "onb forms: apagar" on public.onboarding_forms;
create policy "onb forms: apagar" on public.onboarding_forms for delete to authenticated using ((select public.is_manager()));
drop policy if exists "onb forms: editar" on public.onboarding_forms;
create policy "onb forms: editar" on public.onboarding_forms for update to authenticated using ((select public.is_reviewer())) with check ((select public.is_reviewer()));
drop policy if exists "onb checklist: ver" on public.onboarding_checklists;
create policy "onb checklist: ver" on public.onboarding_checklists for select to authenticated
  using ((select public.is_reviewer()) or profile_id = (select auth.uid()));
drop policy if exists "onb checklist: gerir" on public.onboarding_checklists;
create policy "onb checklist: gerir" on public.onboarding_checklists for all to authenticated
  using ((select public.is_manager()) or (kind = 'cliente' and (select public.is_reviewer())) or profile_id = (select auth.uid()))
  with check ((select public.is_manager()) or (kind = 'cliente' and (select public.is_reviewer())) or profile_id = (select auth.uid()));
-- automações: produção/aprovação cria e acompanha; o robô (função ig-webhook) grava conversas e eventos
drop policy if exists "auto: ver" on public.automations;
create policy "auto: ver" on public.automations for select to authenticated using ((select public.is_reviewer()));
drop policy if exists "auto: gerir" on public.automations;
create policy "auto: gerir" on public.automations for all to authenticated using ((select public.is_reviewer())) with check ((select public.is_reviewer()));
drop policy if exists "auto runs: ver" on public.automation_runs;
create policy "auto runs: ver" on public.automation_runs for select to authenticated using ((select public.is_reviewer()));
drop policy if exists "auto runs: marcar venda" on public.automation_runs;
create policy "auto runs: marcar venda" on public.automation_runs for update to authenticated using ((select public.is_reviewer())) with check ((select public.is_reviewer()));
drop policy if exists "auto eventos: ver" on public.automation_events;
create policy "auto eventos: ver" on public.automation_events for select to authenticated using ((select public.is_reviewer()));
drop policy if exists "auto eventos: venda" on public.automation_events;
create policy "auto eventos: venda" on public.automation_events for insert to authenticated with check ((select public.is_reviewer()) and kind = 'venda');
-- checklist: quem vê a peça vê e marca o checklist
drop policy if exists "checklist: ver" on public.task_checklist;
create policy "checklist: ver" on public.task_checklist for select to authenticated
  using ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_checklist.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "checklist: criar" on public.task_checklist;
create policy "checklist: criar" on public.task_checklist for insert to authenticated
  with check ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_checklist.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "checklist: marcar" on public.task_checklist;
create policy "checklist: marcar" on public.task_checklist for update to authenticated
  using ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_checklist.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "checklist: apagar" on public.task_checklist;
create policy "checklist: apagar" on public.task_checklist for delete to authenticated
  using ((select public.is_reviewer()) or created_by = (select auth.uid()));
drop policy if exists "ver anexos" on public.task_attachments;
create policy "ver anexos" on public.task_attachments for select to authenticated
  using ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_attachments.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "criar anexos" on public.task_attachments;
create policy "criar anexos" on public.task_attachments for insert to authenticated
  with check ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_attachments.root_id and t.assigned_to = (select auth.uid())));
drop policy if exists "apagar anexos" on public.task_attachments;
create policy "apagar anexos" on public.task_attachments for delete to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()));

drop policy if exists "responder jeremias" on public.pulses;
create policy "responder jeremias" on public.pulses for insert to authenticated
  with check ((select public.is_member()) and user_id = (select auth.uid()));
drop policy if exists "ver energia" on public.pulses;
create policy "ver energia" on public.pulses for select to authenticated
  using ((select public.is_manager()) or user_id = (select auth.uid()));

-- agenda: o time vê os compromissos da agência; os privados só quem criou e os convidados
drop policy if exists "agenda: ver" on public.events;
create policy "agenda: ver" on public.events for select to authenticated
  using ((select public.is_member()) and (not private or created_by = (select auth.uid()) or (select auth.uid()) = any(attendees) or (select public.is_admin())));
drop policy if exists "agenda: criar" on public.events;
create policy "agenda: criar" on public.events for insert to authenticated
  with check ((select public.is_member()) and created_by = (select auth.uid()));
drop policy if exists "agenda: editar" on public.events;
create policy "agenda: editar" on public.events for update to authenticated
  using (created_by = (select auth.uid()) or (select public.is_manager())) with check ((select public.is_member()));
drop policy if exists "agenda: apagar" on public.events;
create policy "agenda: apagar" on public.events for delete to authenticated
  using (created_by = (select auth.uid()) or (select public.is_manager()));
-- conversas com a IA: cada pessoa só vê e apaga as suas (quem grava as respostas é a função jeremias-ia)
drop policy if exists "ia: minhas conversas" on public.ai_chats;
create policy "ia: minhas conversas" on public.ai_chats for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "ia: apagar conversa" on public.ai_chats;
create policy "ia: apagar conversa" on public.ai_chats for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists "ia: renomear conversa" on public.ai_chats;
create policy "ia: renomear conversa" on public.ai_chats for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "ia: minhas mensagens" on public.ai_messages;
create policy "ia: minhas mensagens" on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_chats c where c.id = chat_id and c.user_id = (select auth.uid())));
drop policy if exists "ler configuracoes" on public.app_settings;
create policy "ler configuracoes" on public.app_settings for select to authenticated using ((select public.is_member()));
drop policy if exists "ler chat" on public.messages;
create policy "ler chat" on public.messages for select to authenticated using ((select public.is_member()));
drop policy if exists "escrever chat" on public.messages;
create policy "escrever chat" on public.messages for insert to authenticated
  with check ((select public.is_member()) and user_id = (select auth.uid()));
drop policy if exists "apagar chat" on public.messages;
create policy "apagar chat" on public.messages for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_manager()));

-- ---------- Permissões das tabelas ---------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.tasks, public.clients,
  public.task_attachments, public.messages to authenticated;
grant select, insert on public.pulses to authenticated;
grant select on public.star_days, public.pipeline to authenticated;
grant execute on function public.daily_rollover() to authenticated;
grant execute on function public.set_member(uuid, text, text) to authenticated;
grant select on public.app_settings to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, update, delete on public.task_checklist to authenticated;
grant select, insert, update, delete on public.onboarding_templates, public.onboarding_forms, public.onboarding_checklists to authenticated;
grant execute on function public.new_onboarding_form(uuid, uuid, int) to authenticated;
grant execute on function public.renew_onboarding_form(uuid, int) to authenticated;
grant execute on function public.google_status() to authenticated;
grant select, insert, update, delete on public.automations to authenticated;
grant select, update on public.automation_runs to authenticated;
grant select, insert on public.automation_events to authenticated;
grant execute on function public.google_disconnect() to authenticated;
revoke all on public.google_tokens from anon, authenticated;
revoke all on public.google_agency from anon, authenticated;
grant execute on function public.get_onboarding(text) to anon, authenticated;
grant execute on function public.save_onboarding(text, jsonb, int, boolean, text) to anon, authenticated;
grant execute on function public.onboarding_token_ok(text) to anon, authenticated;
grant select, update, delete on public.ai_chats to authenticated;
grant select on public.ai_messages to authenticated;
grant execute on function public.save_settings(jsonb) to authenticated;
grant execute on function public.review_task(uuid, text, text, text) to authenticated;
grant execute on function public.confirm_schedule(uuid, timestamptz, text, text) to authenticated;
grant execute on function public.unconfirm_schedule(uuid) to authenticated;
grant execute on function public.publish_now(uuid) to authenticated;
grant select on public.report_links to authenticated;
grant select, delete on public.report_feedback to authenticated;
grant execute on function public.new_report_link(uuid) to authenticated;
grant execute on function public.get_report_share(text) to anon, authenticated;
grant execute on function public.submit_report_feedback(text, int, text) to anon, authenticated;
grant select, insert, delete on public.task_comments to authenticated;
grant execute on function public.delete_task(uuid) to authenticated;
grant select, insert, update, delete on public.client_plans, public.finance_entries, public.goals to authenticated;
grant select on public.ad_balances, public.ad_balance_history to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.finance_sync() to authenticated;
grant execute on function public.goals_progress() to authenticated;
grant execute on function public.set_ad_threshold(uuid, numeric) to authenticated;
grant select on public.approval_links to authenticated;
grant select, delete on public.reports to authenticated;
grant execute on function public.new_approval_link(uuid) to authenticated;
grant usage on schema public to anon;
grant execute on function public.get_approval(text) to anon, authenticated;
grant execute on function public.approval_token_ok(text) to anon, authenticated;
grant execute on function public.submit_approval(text, text, text, json) to anon, authenticated;
revoke execute on function public._request_change(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public._new_approval_link(uuid, uuid) from public, anon, authenticated;

-- funções internas (Edge Functions) usam o service_role: precisa ler e gravar tudo
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ---------- Arquivos: fotos de perfil e anexos (Supabase Storage) --------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)  on conflict (id) do nothing;
    insert into storage.buckets (id, name, public) values ('anexos',  'anexos',  true)  on conflict (id) do nothing;
    -- o cliente precisa ver as imagens/vídeos pelo link; os caminhos têm códigos aleatórios
    update storage.buckets set public = true where id = 'anexos';

    drop policy if exists "fotos: enviar a propria" on storage.objects;
    create policy "fotos: enviar a propria" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
    drop policy if exists "fotos: trocar a propria" on storage.objects;
    create policy "fotos: trocar a propria" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
    drop policy if exists "fotos: ver" on storage.objects;
    create policy "fotos: ver" on storage.objects for select to authenticated
      using (bucket_id = 'avatars');
    drop policy if exists "anexos: equipe envia" on storage.objects;
    create policy "anexos: equipe envia" on storage.objects for insert to authenticated
      with check (bucket_id = 'anexos' and (select public.is_member()));
    drop policy if exists "anexos: cliente envia" on storage.objects;
    create policy "anexos: cliente envia" on storage.objects for insert to anon
      with check (bucket_id = 'anexos' and (storage.foldername(name))[1] = 'cliente'
                  and public.approval_token_ok((storage.foldername(name))[2]));
    drop policy if exists "anexos: onboarding do cliente" on storage.objects;
    create policy "anexos: onboarding do cliente" on storage.objects for insert to anon
      with check (bucket_id = 'anexos' and (storage.foldername(name))[1] = 'onboarding'
                  and public.onboarding_token_ok((storage.foldername(name))[2]));
    drop policy if exists "anexos: equipe abre" on storage.objects;
    create policy "anexos: equipe abre" on storage.objects for select to authenticated
      using (bucket_id = 'anexos' and (select public.is_member()));
  end if;
end $$;

-- ---------- Chat em tempo real -------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
      alter publication supabase_realtime add table public.tasks;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'task_comments') then
      alter publication supabase_realtime add table public.task_comments;
    end if;
  end if;
end $$;

-- ---------- Conta Azul (sincronização nos dois sentidos) ----------------------
-- Uma conexão da agência (o administrador conecta uma vez). A função "contaazul" leva o que muda no CRM
-- para a Conta Azul e traz o que muda na Conta Azul para o CRM (a cada 5 minutos e no botão Sincronizar).
create table if not exists public.contaazul_conn (
  id            int primary key default 1 check (id = 1),
  access_token  text,
  refresh_token text not null,
  expires_at    timestamptz,
  company       text,
  connected_by  uuid references public.profiles(id) on delete set null,
  connected_at  timestamptz not null default now(),
  config        jsonb not null default '{}',
  sync_lock     timestamptz,
  last_sync_at  timestamptz,
  last_full_at  timestamptz,
  last_error    text,
  last_result   jsonb
);
alter table public.contaazul_conn enable row level security;
revoke all on public.contaazul_conn from anon, authenticated;

alter table public.finance_entries drop constraint if exists finance_entries_source_check;
alter table public.finance_entries add constraint finance_entries_source_check check (source in ('plano','avulso','manual','contaazul'));
alter table public.finance_entries add column if not exists ca_parcela_id text;
alter table public.finance_entries add column if not exists ca_evento_id  text;
alter table public.finance_entries add column if not exists ca_synced_at  timestamptz;
alter table public.finance_entries add column if not exists ca_dirty      boolean not null default false;
alter table public.finance_entries add column if not exists ca_error      text;
alter table public.finance_entries add column if not exists ca_party      text;
create unique index if not exists finance_ca_parcela on public.finance_entries (ca_parcela_id) where ca_parcela_id is not null;
create index if not exists finance_ca_dirty on public.finance_entries (ca_dirty) where ca_dirty;

alter table public.clients add column if not exists ca_id        text;
alter table public.clients add column if not exists ca_synced_at timestamptz;
alter table public.clients add column if not exists ca_dirty     boolean not null default false;
alter table public.clients add column if not exists ca_error     text;
alter table public.clients add column if not exists document     text;
alter table public.clients add column if not exists email        text;
alter table public.clients add column if not exists phone        text;
create unique index if not exists clients_ca_id on public.clients (ca_id) where ca_id is not null;

-- O que a equipe muda no CRM fica marcado para ir à Conta Azul. O que a sincronização grava
-- (ela sempre atualiza ca_synced_at) não é marcado, para não virar um vai-e-volta.
create or replace function public.ca_mark_entry() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.ca_synced_at is null then new.ca_dirty := true; end if;
  elsif new.ca_synced_at is not distinct from old.ca_synced_at
        and (new.kind, new.client_id, new.description, new.category, new.amount, new.due_date, new.paid_at, new.status, new.notes)
            is distinct from (old.kind, old.client_id, old.description, old.category, old.amount, old.due_date, old.paid_at, old.status, old.notes) then
    new.ca_dirty := true;
  end if;
  return new;
end $$;
drop trigger if exists ca_mark_entry on public.finance_entries;
create trigger ca_mark_entry before insert or update on public.finance_entries for each row execute function public.ca_mark_entry();

create or replace function public.ca_mark_client() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.ca_synced_at is null then new.ca_dirty := true; end if;
  elsif new.ca_synced_at is not distinct from old.ca_synced_at
        and (new.name, new.active, new.removed_at, new.document, new.email, new.phone)
            is distinct from (old.name, old.active, old.removed_at, old.document, old.email, old.phone) then
    new.ca_dirty := true;
  end if;
  return new;
end $$;
drop trigger if exists ca_mark_client on public.clients;
create trigger ca_mark_client before insert or update on public.clients for each row execute function public.ca_mark_client();

-- A API da Conta Azul não exclui lançamentos: quem já está lá é excluído na Conta Azul (some do CRM sozinho).
create or replace function public.ca_block_delete() returns trigger language plpgsql as $$
begin
  if old.ca_parcela_id is not null and auth.uid() is not null and exists (select 1 from public.contaazul_conn where id = 1) then
    raise exception 'Este lançamento está na Conta Azul. Exclua por lá (ou marque como Cancelado aqui): ele some do CRM na próxima sincronização.';
  end if;
  return old;
end $$;
drop trigger if exists ca_block_delete on public.finance_entries;
create trigger ca_block_delete before delete on public.finance_entries for each row execute function public.ca_block_delete();

create or replace function public.contaazul_status() returns json
language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then json_build_object('connected', false)
    else coalesce((select json_build_object('connected', true, 'company', company, 'connected_at', connected_at, 'config', config,
      'last_sync_at', last_sync_at, 'last_full_at', last_full_at, 'last_error', last_error, 'last_result', last_result,
      'pending', (select count(*) from public.finance_entries where ca_dirty) + (select count(*) from public.clients where ca_dirty and removed_at is null),
      'errors', (select count(*) from public.finance_entries where ca_error is not null) + (select count(*) from public.clients where ca_error is not null))
      from public.contaazul_conn where id = 1), json_build_object('connected', false)) end
$$;
grant execute on function public.contaazul_status() to authenticated;

-- ---------- Jeremias: cobranças de hora em hora por notificação (push) ----------
-- Cada aparelho que ativa as notificações fica salvo aqui. As chaves do push (VAPID) são criadas
-- sozinhas pela função "jeremias-push" na primeira vez e ficam guardadas só no banco.
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  device     text not null default '',
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push: o próprio aparelho" on public.push_subscriptions;
create policy "push: o próprio aparelho" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create table if not exists public.push_keys (
  id            int primary key default 1 check (id = 1),
  vapid_public  text not null,
  vapid_private text not null,
  secret        text not null,
  created_at    timestamptz not null default now()
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

-- ---------- Avisos de reunião (notificação 15 min antes e resumo do dia às 8h) ----------
create table if not exists public.event_notifications (
  key     text primary key,           -- ex.: crm:<id>:15 · g:<id>:15 · resumo:<data>:<pessoa>
  sent_at timestamptz not null default now()
);
alter table public.event_notifications enable row level security;
revoke all on public.event_notifications from anon, authenticated;

-- ---------- Funções personalizadas (o administrador cria em Configurações → Pessoas e funções) ----------
-- As funções novas ficam em app_settings.data.roles = [{ "key": "...", "label": "..." }].
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role ~ '^[a-z][a-z0-9_]{1,39}$');
alter table public.ai_chats drop constraint if exists ai_chats_agent_check;
alter table public.ai_chats add constraint ai_chats_agent_check check (agent ~ '^[a-z][a-z0-9_]{1,39}$');

create or replace function public.role_exists(p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_role in ('pendente','admin','gestora','designer_editor','editor_filmmaker','social_media','trafego')
      or exists (select 1 from public.app_settings s, jsonb_array_elements(coalesce(s.data->'roles', '[]'::jsonb)) r
                 where s.id = 1 and r->>'key' = p_role)
$$;

create or replace function public.set_member(p_id uuid, p_name text, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Sem permissão'; end if;
  if not public.role_exists(p_role) then raise exception 'Essa função não existe mais. Atualize a página.'; end if;
  -- só o administrador cria outro administrador ou mexe em um administrador
  if not public.is_admin() and (p_role = 'admin' or (select role from public.profiles where id = p_id) = 'admin') then
    raise exception 'Só o administrador pode alterar administradores';
  end if;
  if p_id = auth.uid() and p_role <> 'admin' and public.is_admin()
     and (select count(*) from public.profiles where role = 'admin' and active and removed_at is null) <= 1 then
    raise exception 'Você é o único administrador. Defina outro administrador antes de trocar sua função.';
  end if;
  update public.profiles set name = p_name, role = p_role where id = p_id;
end $$;

-- ---------- Avatar: a capivara virou alce ----------
alter table public.profiles alter column avatar set default 'alce';
update public.profiles set avatar = 'alce' where avatar = 'capivara';

-- ---------- Anexos: arquivos de até 150 MB (vídeos das tarefas) ----------
-- Também é preciso subir o limite geral em Storage → Settings (no plano gratuito do Supabase o máximo é 50 MB).
do $$ begin update storage.buckets set file_size_limit = 157286400 where id = 'anexos'; exception when others then null; end $$;

-- ---------- Conserto: contas que existem no login mas não têm perfil no CRM ----------
-- Cria o perfil que faltar (aparece como "aguardando função" para o administrador escolher o cargo).
insert into public.profiles (id, email, name)
select u.id, u.email, coalesce(u.raw_user_meta_data->>'name', split_part(u.email, '@', 1))
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- ---------- Quadro: reordenar os cartões (arrastar e soltar, como no Trello) ----------
alter table public.tasks add column if not exists board_pos double precision;
create or replace function public.reorder_board(p_roots uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Sem permissão'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.tasks t set board_pos = x.ord
    from unnest(p_roots) with ordinality as x(id, ord)
   where t.root_id = x.id;
end $$;
grant execute on function public.reorder_board(uuid[]) to authenticated;


-- =====================================================================
-- Avisos de mudança de etapa (pop-up com som no CRM + push no celular)
-- Recebem: o responsável atual (quem produz ou quem revisa), quem produziu,
-- quem criou a tarefa e a gestão. Quem fez a mudança não recebe.
-- =====================================================================
create table if not exists public.task_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  task_id    uuid references public.tasks(id) on delete cascade,
  root_id    uuid,
  stage      text not null default '',
  title      text not null default '',
  body       text not null default '',
  dedup      text unique,
  pushed_at  timestamptz,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists task_notifications_user on public.task_notifications (user_id, created_at desc);
alter table public.task_notifications enable row level security;
drop policy if exists tn_select on public.task_notifications;
create policy tn_select on public.task_notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists tn_update on public.task_notifications;
create policy tn_update on public.task_notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, update on public.task_notifications to authenticated;

-- quem está na equipe de revisão (social media, gestão e admin, ou o que estiver nas Configurações)
create or replace function public.reviewer_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles
   where active and removed_at is null
     and (role = 'admin' or role = any(public.perm_roles('reviewer', array['admin','gestora','social_media'])))
$$;
create or replace function public.manager_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles
   where active and removed_at is null
     and (role = 'admin' or role = any(public.perm_roles('manager', array['admin','gestora'])))
$$;

create or replace function public.task_stage_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  actor_name text := coalesce((select split_part(name, ' ', 1) from public.profiles where id = auth.uid()), '');
  cli text := coalesce((select name from public.clients where id = new.client_id), '');
  ttl text; msg text; n int := 0;
  review_stage boolean := new.stage in ('revisao_interna','revisao_cliente','agendamento','concluido');
begin
  if tg_op = 'UPDATE' and old.stage is not distinct from new.stage then return null; end if;
  if tg_op = 'INSERT' and new.stage = 'a_fazer' then return null; end if; -- tarefa nova já tem o próprio aviso de criação
  ttl := case new.stage
    when 'a_fazer'         then '📋 Voltou para A fazer'
    when 'em_producao'     then '🎬 Em produção'
    when 'revisao_interna' then '📝 Nova peça para revisão interna'
    when 'em_alteracao'    then '✏️ Pediram alteração'
    when 'revisao_cliente' then '📤 Enviada para o cliente aprovar'
    when 'agendamento'     then '✅ Cliente aprovou: agendar'
    when 'concluido'       then '🎉 Peça concluída'
    else 'Tarefa mudou de etapa' end;
  msg := new.title || case when cli <> '' then ' · ' || cli else '' end
         || case when actor_name <> '' then ' — por ' || actor_name else '' end
         || case when new.stage = 'em_alteracao' and coalesce(new.review_note, '') <> '' then E'\n' || new.review_note else '' end;

  insert into public.task_notifications (user_id, task_id, root_id, stage, title, body, dedup)
  select u, new.id, coalesce(new.root_id, new.id), new.stage, ttl, msg,
         u::text || ':' || coalesce(new.root_id, new.id)::text || ':' || new.stage || ':' || to_char(date_trunc('minute', now()), 'YYYYMMDDHH24MI')
    from (
      select new.assigned_to as u                                   -- quem produz
      union select new.created_by                                    -- quem criou
      union select new.reviewer_id where review_stage                -- quem revisa
      union select r from public.reviewer_ids() r                    -- a equipe de revisão, enquanto ninguém assumiu
        where new.stage = 'revisao_interna' and new.reviewer_id is null
      union select m from public.manager_ids() m                     -- a gestão
    ) x
   where u is not null and u is distinct from actor
     and exists (select 1 from public.profiles p where p.id = u and p.active and p.removed_at is null)
  on conflict (dedup) do nothing;
  get diagnostics n = row_count;

  -- manda o push na hora (se o pg_net não estiver ativo, o agendamento de 1 em 1 minuto envia)
  if n > 0 then
    begin
      perform net.http_post(
        url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := '{"tasks": true}'::jsonb);
    exception when others then null;
    end;
  end if;
  return null;
end $$;

drop trigger if exists task_stage_notify on public.tasks;
create trigger task_stage_notify after insert or update on public.tasks
  for each row execute function public.task_stage_notify();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'task_notifications') then
    alter publication supabase_realtime add table public.task_notifications;
  end if;
end $$;


-- =====================================================================
-- Estrelas por mérito: o administrador dá (ou tira) estrelas com um motivo
-- =====================================================================
create table if not exists public.star_awards (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  stars      int not null check (stars between -100 and 100 and stars <> 0),
  reason     text not null default '',
  given_by   uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists star_awards_user on public.star_awards (user_id, created_at desc);
alter table public.star_awards enable row level security;
drop policy if exists sa_select on public.star_awards;
create policy sa_select on public.star_awards for select to authenticated using ((select public.is_member()));
grant select on public.star_awards to authenticated;

-- as estrelas que já existiam (dias perfeitos) entram no histórico uma vez só, na data em que foram ganhas
do $$
begin
  if not exists (select 1 from public.star_awards) then
    insert into public.star_awards (user_id, stars, reason, created_at)
    select d.user_id, 1, 'Dia perfeito', (d.day::timestamp + interval '18 hours') at time zone 'America/Sao_Paulo'
      from public.star_days d join public.profiles p on p.id = d.user_id
     where d.earned;
  end if;
end $$;

create or replace function public.give_stars(p_user uuid, p_stars int, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare nm text; total int;
begin
  if not public.is_admin() then raise exception 'Só o administrador dá estrelas'; end if;
  if coalesce(p_stars, 0) = 0 or abs(p_stars) > 100 then raise exception 'Escolha de 1 a 100 estrelas'; end if;
  if not exists (select 1 from public.profiles where id = p_user and removed_at is null) then raise exception 'Pessoa não encontrada'; end if;
  insert into public.star_awards (user_id, stars, reason, given_by) values (p_user, p_stars, left(coalesce(p_reason, ''), 300), auth.uid());
  select coalesce(sum(stars), 0) into total from public.star_awards where user_id = p_user;
  perform set_config('app.bypass', 'on', true);
  update public.profiles set stars = greatest(total, 0) where id = p_user;
  nm := coalesce((select split_part(name, ' ', 1) from public.profiles where id = auth.uid()), '');
  if p_user is distinct from auth.uid() then
    insert into public.task_notifications (user_id, stage, title, body)
    values (p_user, 'estrela',
            case when p_stars > 0 then '⭐ Você ganhou ' || p_stars || ' estrela' || case when p_stars > 1 then 's' else '' end || '!'
                 else 'Ajuste nas suas estrelas (' || p_stars || ')' end,
            case when coalesce(p_reason, '') <> '' then p_reason else 'Por mérito' end || case when nm <> '' then ' — ' || nm else '' end);
    begin
      perform net.http_post(url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
        headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"tasks": true}'::jsonb);
    exception when others then null;
    end;
  end if;
end $$;
grant execute on function public.give_stars(uuid, int, text) to authenticated;

-- total de cada pessoa = soma do histórico
update public.profiles p set stars = greatest(coalesce((select sum(stars) from public.star_awards a where a.user_id = p.id), 0), 0)
 where p.stars is distinct from greatest(coalesce((select sum(stars) from public.star_awards a where a.user_id = p.id), 0), 0);

-- quem produz manda a peça para a revisão interna (o status vira Finalizada sozinho)
create or replace function public.send_to_review(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id;
  if not found then raise exception 'Tarefa não encontrada'; end if;
  if t.assigned_to is distinct from auth.uid() and not public.is_reviewer() and not public.is_manager() then raise exception 'Sem permissão'; end if;
  if t.stage not in ('a_fazer','em_producao','em_alteracao') then raise exception 'Essa peça já está na revisão'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.tasks set stage = 'revisao_interna', stage_at = now() where id = t.id;
end $$;
grant execute on function public.send_to_review(uuid) to authenticated;

-- tarefas que ainda estavam "a marcar" passam a seguir a etapa
update public.tasks set stage = stage where status in ('pendente','em_alteracao');


-- ---------- Histórico de etapas: quem moveu, quando e por onde ----------
create table if not exists public.task_stage_log (
  id         bigint generated always as identity primary key,
  task_id    uuid references public.tasks(id) on delete cascade,
  root_id    uuid not null,
  from_stage text,
  to_stage   text not null,
  user_id    uuid references public.profiles(id) on delete set null,
  via        text not null default 'equipe',
  created_at timestamptz not null default now()
);
create index if not exists task_stage_log_root on public.task_stage_log (root_id, created_at);
alter table public.task_stage_log enable row level security;
drop policy if exists "ver historico de etapas" on public.task_stage_log;
create policy "ver historico de etapas" on public.task_stage_log for select to authenticated
  using ((select public.is_reviewer()) or exists (select 1 from public.tasks t where t.root_id = task_stage_log.root_id and t.assigned_to = (select auth.uid())));
grant select on public.task_stage_log to authenticated;

create or replace function public.task_stage_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev text; v text := nullif(current_setting('app.via', true), '');
begin
  if tg_op = 'UPDATE' then
    if old.stage is not distinct from new.stage then return null; end if;
    prev := old.stage;
  else
    if new.carried_from is not null then return null; end if; -- cópia da virada do dia
    select stage into prev from public.tasks
     where root_id = new.root_id and id <> new.id order by created_at desc limit 1;
    if prev is not distinct from new.stage then return null; end if;
  end if;
  insert into public.task_stage_log (task_id, root_id, from_stage, to_stage, user_id, via)
  values (new.id, coalesce(new.root_id, new.id), prev, new.stage, auth.uid(),
          coalesce(v, case when auth.uid() is null then 'sistema' else 'equipe' end));
  return null;
end $$;
drop trigger if exists task_stage_audit on public.tasks;
create trigger task_stage_audit after insert or update on public.tasks
  for each row execute function public.task_stage_audit();

-- ---------- Conversa da tarefa: aviso de mensagem nova + mensagens não lidas ----------
create table if not exists public.task_comment_reads (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  root_id  uuid not null,
  read_at  timestamptz not null default now(),
  primary key (user_id, root_id)
);
alter table public.task_comment_reads enable row level security;
drop policy if exists "leituras: minhas" on public.task_comment_reads;
create policy "leituras: minhas" on public.task_comment_reads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.task_comment_reads to authenticated;

-- marcar a conversa da peça como lida
create or replace function public.mark_comments_read(p_root uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.task_comment_reads (user_id, root_id, read_at) values (auth.uid(), p_root, now())
  on conflict (user_id, root_id) do update set read_at = now();
  update public.task_notifications set read_at = now()
   where user_id = auth.uid() and root_id = p_root and stage = 'conversa' and read_at is null;
$$;

-- mensagens não lidas por peça (últimos 30 dias), só das peças que a pessoa vê
create or replace function public.unread_comments() returns table (root_id uuid, n int)
language sql stable security definer set search_path = public as $$
  select c.root_id, count(*)::int
    from public.task_comments c
    left join public.task_comment_reads r on r.user_id = auth.uid() and r.root_id = c.root_id
   where c.created_at > greatest(coalesce(r.read_at, '-infinity'), now() - interval '30 days')
     and c.user_id is distinct from auth.uid()
     and (public.is_reviewer() or exists (select 1 from public.tasks t where t.root_id = c.root_id and t.assigned_to = auth.uid()))
   group by c.root_id
$$;
grant execute on function public.mark_comments_read(uuid), public.unread_comments() to authenticated;

create or replace function public.task_comment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t public.tasks := public.latest_task(new.root_id);
  who text := case when new.from_client then coalesce(nullif(new.author_name, ''), 'Cliente') || ' (cliente)'
                   else coalesce((select split_part(name, ' ', 1) from public.profiles where id = new.user_id), nullif(new.author_name, ''), 'Alguém') end;
  n int := 0;
begin
  if t.id is null then return null; end if;
  -- quem fala na conversa já está lendo: conta como lida para o autor
  if new.user_id is not null then
    insert into public.task_comment_reads (user_id, root_id, read_at) values (new.user_id, new.root_id, now())
    on conflict (user_id, root_id) do update set read_at = now();
  end if;
  -- aprovação e pedido de alteração já avisam pela mudança de etapa
  if new.kind <> 'comentario' then return null; end if;
  insert into public.task_notifications (user_id, task_id, root_id, stage, title, body, dedup)
  select u, t.id, new.root_id, 'conversa',
         '💬 ' || who || ' na conversa',
         t.title || E'\n' || left(regexp_replace(new.body, '\s+', ' ', 'g'), 160),
         'cm:' || new.id || ':' || u
    from (
      select a.assigned_to as u from public.tasks a where a.root_id = new.root_id   -- quem produz (todas as cópias)
      union select t.created_by
      union select t.reviewer_id
      union select c.user_id from public.task_comments c where c.root_id = new.root_id and c.id <> new.id  -- quem já conversou
      union select r from public.reviewer_ids() r where t.reviewer_id is null and new.from_client      -- cliente falou e ninguém assumiu
    ) x
   where u is not null and u is distinct from new.user_id
     and exists (select 1 from public.profiles p where p.id = u and p.active and p.removed_at is null)
  on conflict (dedup) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    begin
      perform net.http_post(
        url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := '{"tasks": true}'::jsonb);
    exception when others then null;
    end;
  end if;
  return null;
end $$;
drop trigger if exists task_comment_notify on public.task_comments;
create trigger task_comment_notify after insert on public.task_comments
  for each row execute function public.task_comment_notify();

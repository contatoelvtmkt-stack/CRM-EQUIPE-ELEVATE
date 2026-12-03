-- =====================================================================
-- Publicador automático do Instagram: chama a função "ig-publish"
-- a cada 5 minutos. Rode DEPOIS de publicar as funções no Supabase.
-- Pode rodar de novo sem problema.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  perform cron.unschedule('ig-publish');
exception when others then null; -- ainda não existia
end $$;

select cron.schedule(
  'ig-publish',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/ig-publish',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"origem": "cron"}'::jsonb
     ) $$
);

-- Relatórios mensais: todo dia 1, às 6h (horário de Brasília), gera o mês anterior de cada cliente
do $$
begin
  perform cron.unschedule('relatorios-mensais');
exception when others then null;
end $$;

select cron.schedule(
  'relatorios-mensais',
  '0 9 1 * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/meta-report',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"monthly": true}'::jsonb,
       timeout_milliseconds := 120000
     ) $$
);

-- Saldos das contas de anúncios: atualiza de hora em hora
do $$
begin
  perform cron.unschedule('saldos-anuncios');
exception when others then null;
end $$;

select cron.schedule(
  'saldos-anuncios',
  '17 * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/ads-balance',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"origem": "cron"}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

-- Automações do Instagram: continua as conversas que estavam no "Esperar" (a cada minuto)
do $$
begin
  perform cron.unschedule('ig-automacoes');
exception when others then null;
end $$;

select cron.schedule(
  'ig-automacoes',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/ig-webhook',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"tick": true}'::jsonb
     ) $$
);

-- Conta Azul: leva o que mudou no CRM e traz o que mudou na Conta Azul (a cada 5 minutos)
do $$
begin
  perform cron.unschedule('conta-azul');
exception when others then null;
end $$;

select cron.schedule(
  'conta-azul',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/contaazul',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"tick": true}'::jsonb,
       timeout_milliseconds := 120000
     ) $$
);

-- Jeremias: cobrança de hora em hora, 8h às 18h (Brasília), segunda a sexta, por notificação no celular/computador
do $$
begin
  perform cron.unschedule('jeremias-cobranca');
exception when others then null;
end $$;

select cron.schedule(
  'jeremias-cobranca',
  '0 11-21 * * 1-5',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"tick": true}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

-- Avisos de reunião: 15 minutos antes (e o resumo do dia às 8h), conferido a cada 5 minutos
do $$
begin
  perform cron.unschedule('avisos-reuniao');
exception when others then null;
end $$;

select cron.schedule(
  'avisos-reuniao',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"meetings": true}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

-- Avisos de tarefas que mudaram de etapa: o banco já manda na hora; isto reenvia o que ficou para trás (a cada minuto)
do $$
begin
  perform cron.unschedule('avisos-tarefas');
exception when others then null;
end $$;

select cron.schedule(
  'avisos-tarefas',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"tasks": true}'::jsonb
     ) $$
);

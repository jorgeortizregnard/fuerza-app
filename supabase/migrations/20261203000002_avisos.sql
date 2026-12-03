-- Avisos al móvil (Web Push): suscripciones, registro de avisos enviados y disparadores.
-- Los avisos los envía la función «push» (supabase/functions/push).

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Un móvil o navegador por fila. Cada usuario gestiona solo las suyas.
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Avisos ya enviados (evita repetir el mismo aviso). Solo lo usa la función.
create table if not exists public.push_log (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  kind     text not null,
  ref      text not null,
  sent_at  timestamptz not null default now(),
  unique (kind, ref)
);
alter table public.push_log enable row level security;

-- Claves VAPID: la función las crea la primera vez. Sin políticas: nadie de la app puede leerlas.
create table if not exists public.push_config (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_key text not null
);
alter table public.push_config enable row level security;

-- Llama a la función de avisos sin esperar respuesta
create or replace function public.fuerza_push(payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://zfrhihtgsfdlerjmfqmi.supabase.co/functions/v1/push',
    body := payload,
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
exception when others then
  null; -- un fallo al avisar nunca debe impedir guardar el mensaje
end $$;
revoke execute on function public.fuerza_push(jsonb) from public, anon, authenticated;

-- Mensaje nuevo en el chat
create or replace function public.trg_push_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.fuerza_push(jsonb_build_object('action', 'message', 'id', new.id));
  return new;
end $$;
drop trigger if exists push_message on public.messages;
create trigger push_message after insert on public.messages
  for each row execute function public.trg_push_message();

-- El entrenador responde al feedback de una sesión
create or replace function public.trg_push_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.coach_reply is not null and new.coach_reply is distinct from old.coach_reply then
    perform public.fuerza_push(jsonb_build_object('action', 'reply', 'id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists push_reply on public.session_logs;
create trigger push_reply after update of coach_reply on public.session_logs
  for each row execute function public.trg_push_reply();

-- Cada día a las 9:00 (hora de Madrid en invierno) revisa quién lleva días sin entrenar
select cron.unschedule('fuerza-recordatorios') where exists (select 1 from cron.job where jobname = 'fuerza-recordatorios');
select cron.schedule('fuerza-recordatorios', '0 8 * * *', $$ select public.fuerza_push('{"action": "remind"}'::jsonb) $$);

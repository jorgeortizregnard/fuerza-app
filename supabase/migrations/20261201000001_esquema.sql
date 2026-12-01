-- FUERZA · esquema inicial (fase 1)
-- Usuarios (entrenador / cliente), registro inicial, biblioteca de ejercicios y programas,
-- asignaciones, registro de sesiones y series. Tablas de fase 2 ya creadas: chat, vídeos de
-- clientes, métricas corporales y ciclo menstrual.

create extension if not exists pgcrypto;

-- ───────────────────────── Perfiles ─────────────────────────
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  role         text not null default 'client' check (role in ('coach','client')),
  full_name    text not null default '',
  email        text,
  coach_id     uuid references public.profiles(id) on delete set null,
  invite_code  text unique,               -- solo entrenadores: código que comparten con sus clientes
  intensity_mode text not null default 'rpe' check (intensity_mode in ('rpe','pct1rm')),
  onboarded    boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

-- Funciones auxiliares (security definer para no recursar en RLS)
create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'coach');
$$;

create or replace function public.is_my_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = cid and coach_id = auth.uid());
$$;

create or replace function public.my_coach_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coach_id from profiles where id = auth.uid();
$$;

-- El cliente mismo o su entrenador
create or replace function public.can_see_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select cid = auth.uid() or public.is_my_client(cid);
$$;

-- Alta automática del perfil. El primer usuario que se registra es el entrenador.
-- Los clientes llegan con el código de invitación del entrenador en los metadatos (invite_code).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_coach uuid;
  v_is_first boolean;
begin
  select not exists (select 1 from profiles where role = 'coach') into v_is_first;
  if v_is_first then
    insert into profiles (id, role, full_name, email, invite_code, onboarded)
    values (new.id, 'coach', coalesce(new.raw_user_meta_data->>'full_name',''), new.email,
            upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)), true);
  else
    select id into v_coach from profiles
      where role = 'coach' and invite_code = upper(trim(coalesce(new.raw_user_meta_data->>'invite_code','')));
    if v_coach is null then
      -- Con un único entrenador, el cliente se asigna a él aunque no traiga código
      select id into v_coach from profiles where role = 'coach' order by created_at limit 1;
    end if;
    insert into profiles (id, role, full_name, email, coach_id)
    values (new.id, 'client', coalesce(new.raw_user_meta_data->>'full_name',''), new.email, v_coach);
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un cliente no puede cambiarse de rol ni de entrenador
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_coach() then
    new.role := old.role;
    new.coach_id := old.coach_id;
    new.invite_code := old.invite_code;
    new.active := old.active;
    new.intensity_mode := old.intensity_mode;
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile();

-- ───────────────────── Registro inicial ─────────────────────
create table public.client_intake (
  client_id        uuid primary key references public.profiles(id) on delete cascade,
  first_name       text not null,
  last_name        text not null,
  birth_date       date,
  height_cm        numeric(5,1),
  weight_kg        numeric(5,1),
  sex              text check (sex in ('mujer','hombre','otro')),
  parq             jsonb not null default '{}'::jsonb,   -- {"q1":false,...,"q7":false}
  parq_flag        boolean not null default false,       -- algún «Sí» → consultar con el médico
  years_experience numeric(4,1),
  used_weights     boolean,
  available_days   text[] not null default '{}',         -- {'lun','mie','vie'}
  goals            text[] not null default '{}',         -- bajar_peso, ganar_musculo, salud, otros
  goals_other      text,
  track_cycle      boolean not null default false,       -- solo mujeres, opcional
  updated_at       timestamptz not null default now()
);

-- ─────────────────── Biblioteca de ejercicios ───────────────────
create table public.exercises (
  id             text primary key,
  name           text not null,
  pattern        text,
  category       text,
  laterality     text,
  equipment      text,
  level          int,
  chain          text,
  chain_step     int,
  intensity_type text,          -- RPE, RPE / %1RM, Reps, Tiempo, Distancia, kcal
  core           text,
  notes          text,
  origin         text,
  video_url      text,          -- enlace de YouTube de Jorge
  regression_id  text references public.exercises(id) on delete set null deferrable initially deferred,
  progression_id text references public.exercises(id) on delete set null deferrable initially deferred,
  updated_at     timestamptz not null default now()
);

create table public.progression_chains (
  id       serial primary key,
  name     text unique not null,
  criteria text,
  steps    text[] not null default '{}'
);

-- ─────────────────────── Programas ───────────────────────
create table public.programs (
  id               text primary key,
  family           text,          -- "Programa 1 · Mujer"
  name             text not null,
  sex              text,
  level            text,
  days_per_week    int not null,
  weeks            int not null default 4,
  description      text,
  next_progression text,
  rules            text[] not null default '{}',
  archived         boolean not null default false,
  created_at       timestamptz not null default now()
);

create table public.program_days (
  id         uuid primary key default gen_random_uuid(),
  program_id text not null references public.programs(id) on delete cascade,
  position   int not null,        -- 1 = Día A
  name       text not null,
  focus      text,
  unique (program_id, position)
);

create table public.program_blocks (
  id       uuid primary key default gen_random_uuid(),
  day_id   uuid not null references public.program_days(id) on delete cascade,
  position int not null,
  name     text not null,
  kind     text not null,         -- movilidad, calentamiento, fuerza, accesorios
  rest     text,
  rounds   int,
  unique (day_id, position)
);

create table public.program_items (
  id             uuid primary key default gen_random_uuid(),
  block_id       uuid not null references public.program_blocks(id) on delete cascade,
  position       int not null,
  order_label    text,            -- "1A."
  exercise_id    text not null references public.exercises(id),
  alternative_id text references public.exercises(id),
  notes          text,
  -- [{week, sets, reps, rpe, pct1rm, text}] una entrada por semana
  prescription   jsonb not null default '[]'::jsonb,
  unique (block_id, position)
);

-- ─────────────────── Asignación y 1RM ───────────────────
create table public.assignments (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.profiles(id) on delete cascade,
  program_id     text not null references public.programs(id),
  start_date     date not null default current_date,
  intensity_mode text not null default 'rpe' check (intensity_mode in ('rpe','pct1rm')),
  status         text not null default 'active' check (status in ('active','finished','paused')),
  coach_notes    text,
  created_at     timestamptz not null default now()
);
create unique index one_active_assignment on public.assignments(client_id) where status = 'active';

create table public.one_rep_maxes (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade,
  exercise_id text not null references public.exercises(id),
  kg          numeric(6,1) not null check (kg > 0),
  tested_on   date not null default current_date,
  source      text not null default 'coach' check (source in ('coach','test','estimated')),
  created_at  timestamptz not null default now()
);

-- ─────────────────── Registro de sesiones ───────────────────
create table public.session_logs (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assignments(id) on delete cascade,
  client_id      uuid not null references public.profiles(id) on delete cascade,
  day_id         uuid not null references public.program_days(id),
  week           int not null check (week between 1 and 12),
  started_at     timestamptz not null default now(),
  completed_at   timestamptz,
  session_rpe    numeric(3,1) check (session_rpe between 1 and 10),
  feeling        int check (feeling between 1 and 5),     -- 1 muy mal … 5 genial
  feedback       text,
  coach_reply    text,
  coach_seen_at  timestamptz,
  cycle_phase    text,                                     -- fase 2: ciclo menstrual
  unique (assignment_id, week, day_id)
);

create table public.set_logs (
  id             uuid primary key default gen_random_uuid(),
  session_log_id uuid not null references public.session_logs(id) on delete cascade,
  item_id        uuid not null references public.program_items(id),
  exercise_id    text not null references public.exercises(id),  -- el realizado (puede ser la alternativa)
  set_number     int not null,
  kg             numeric(6,2),
  reps           text,
  rpe            numeric(3,1) check (rpe between 1 and 10),
  done           boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (session_log_id, item_id, set_number)
);

-- ─────────────── Fase 2 (preparadas, sin pantalla aún) ───────────────
create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade, -- conversación = cliente
  sender_id   uuid not null references public.profiles(id) on delete cascade,
  body        text,
  video_path  text,                -- ruta en el bucket client-videos
  exercise_id text references public.exercises(id),
  session_log_id uuid references public.session_logs(id) on delete set null,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table public.body_metrics (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade,
  measured_on date not null default current_date,
  weight_kg   numeric(5,1),
  waist_cm    numeric(5,1),
  notes       text
);

create table public.cycle_settings (
  client_id        uuid primary key references public.profiles(id) on delete cascade,
  last_period_start date,
  cycle_length     int default 28,
  period_length    int default 5,
  hormonal_contraception boolean default false,
  updated_at       timestamptz not null default now()
);

create table public.cycle_daily (
  client_id  uuid not null references public.profiles(id) on delete cascade,
  day        date not null,
  bleeding   boolean,
  symptoms   text[] not null default '{}',
  energy     int check (energy between 1 and 5),
  notes      text,
  primary key (client_id, day)
);

-- ─────────────────────────── RLS ───────────────────────────
alter table public.profiles           enable row level security;
alter table public.client_intake      enable row level security;
alter table public.exercises          enable row level security;
alter table public.progression_chains enable row level security;
alter table public.programs           enable row level security;
alter table public.program_days       enable row level security;
alter table public.program_blocks     enable row level security;
alter table public.program_items      enable row level security;
alter table public.assignments        enable row level security;
alter table public.one_rep_maxes      enable row level security;
alter table public.session_logs       enable row level security;
alter table public.set_logs           enable row level security;
alter table public.messages           enable row level security;
alter table public.body_metrics       enable row level security;
alter table public.cycle_settings     enable row level security;
alter table public.cycle_daily        enable row level security;

-- Perfiles
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or coach_id = auth.uid()
         or id = public.my_coach_id());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or coach_id = auth.uid());

-- Biblioteca: todos leen, solo el entrenador escribe
do $$
declare t text;
begin
  foreach t in array array['exercises','progression_chains','programs','program_days','program_blocks','program_items'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (true)', t);
    execute format('create policy %1$s_write on public.%1$s for all to authenticated using (public.is_coach()) with check (public.is_coach())', t);
  end loop;
end $$;

-- Datos del cliente: el cliente y su entrenador
create policy intake_all on public.client_intake for all to authenticated
  using (public.can_see_client(client_id)) with check (public.can_see_client(client_id));

create policy assignments_read on public.assignments for select to authenticated
  using (public.can_see_client(client_id));
create policy assignments_write on public.assignments for all to authenticated
  using (public.is_my_client(client_id)) with check (public.is_my_client(client_id));

create policy orm_read on public.one_rep_maxes for select to authenticated
  using (public.can_see_client(client_id));
create policy orm_write on public.one_rep_maxes for all to authenticated
  using (public.can_see_client(client_id)) with check (public.can_see_client(client_id));

create policy sessions_all on public.session_logs for all to authenticated
  using (public.can_see_client(client_id)) with check (public.can_see_client(client_id));

create policy sets_all on public.set_logs for all to authenticated
  using (exists (select 1 from public.session_logs s where s.id = session_log_id and public.can_see_client(s.client_id)))
  with check (exists (select 1 from public.session_logs s where s.id = session_log_id and public.can_see_client(s.client_id)));

create policy messages_read on public.messages for select to authenticated
  using (public.can_see_client(client_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_see_client(client_id));
create policy messages_update on public.messages for update to authenticated
  using (public.can_see_client(client_id));

create policy body_all on public.body_metrics for all to authenticated
  using (public.can_see_client(client_id)) with check (public.can_see_client(client_id));

-- Ciclo: lo escribe solo la clienta; el entrenador puede leerlo
create policy cycle_read on public.cycle_settings for select to authenticated using (public.can_see_client(client_id));
create policy cycle_write on public.cycle_settings for all to authenticated
  using (client_id = auth.uid()) with check (client_id = auth.uid());
create policy cycled_read on public.cycle_daily for select to authenticated using (public.can_see_client(client_id));
create policy cycled_write on public.cycle_daily for all to authenticated
  using (client_id = auth.uid()) with check (client_id = auth.uid());

-- ─────────────────── Vídeos de clientes (fase 2) ───────────────────
-- Bucket privado; ruta = <client_id>/<archivo>. Lo ve el cliente y su entrenador.
insert into storage.buckets (id, name, public) values ('client-videos','client-videos', false)
  on conflict (id) do nothing;

create policy client_videos_read on storage.objects for select to authenticated
  using (bucket_id = 'client-videos' and public.can_see_client(((storage.foldername(name))[1])::uuid));
create policy client_videos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'client-videos' and public.can_see_client(((storage.foldername(name))[1])::uuid));

-- Índices
create index on public.profiles(coach_id);
create index on public.session_logs(client_id, completed_at desc);
create index on public.set_logs(session_log_id);
create index on public.assignments(client_id);
create index on public.messages(client_id, created_at);
create index on public.one_rep_maxes(client_id, exercise_id, tested_on desc);

-- FUERZA · editor de programas y ejercicios
-- · Plantillas (client_id null) y copias propias de cada cliente (client_id = cliente).
-- · Al asignar se copia la plantilla: el entrenador ajusta la copia sin tocar la plantilla.
-- · Archivar oculta un programa sin borrar el historial.
-- · save_program guarda de una vez un programa completo editado en la app.

alter table public.programs
  add column if not exists client_id uuid references public.profiles(id) on delete cascade,
  add column if not exists source_program_id text references public.programs(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists programs_client_idx on public.programs(client_id);

alter table public.exercises
  add column if not exists created_by uuid references public.profiles(id) on delete set null,
  add column if not exists archived boolean not null default false;

-- Reordenar días, bloques y ejercicios dentro de una misma transacción
alter table public.program_days   drop constraint if exists program_days_program_id_position_key;
alter table public.program_blocks drop constraint if exists program_blocks_day_id_position_key;
alter table public.program_items  drop constraint if exists program_items_block_id_position_key;
alter table public.program_days   add constraint program_days_program_id_position_key unique (program_id, position) deferrable initially deferred;
alter table public.program_blocks add constraint program_blocks_day_id_position_key unique (day_id, position) deferrable initially deferred;
alter table public.program_items  add constraint program_items_block_id_position_key unique (block_id, position) deferrable initially deferred;

-- Las copias de un cliente solo las ven él y su entrenador
drop policy if exists programs_read on public.programs;
create policy programs_read on public.programs for select to authenticated
  using (client_id is null or public.can_see_client(client_id));

-- ───────── Copiar un programa completo ─────────
-- Copia interna (sin comprobar permisos; solo la usan copy_program y esta migración)
create or replace function public.copy_program_raw(src text, new_name text, for_client uuid)
returns text
language plpgsql security invoker set search_path = public as $$
declare
  new_id text := 'p_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  d record; b record;
  nd uuid; nb uuid;
begin
  insert into programs (id, family, name, sex, level, days_per_week, weeks, description, next_progression, rules,
                        archived, client_id, source_program_id)
  select new_id, family, coalesce(nullif(trim(new_name), ''), name), sex, level, days_per_week, weeks, description,
         next_progression, rules, false, for_client, src
  from programs where id = src;
  if not found then raise exception 'Programa % no encontrado', src; end if;

  for d in select * from program_days where program_id = src order by position loop
    nd := gen_random_uuid();
    insert into program_days (id, program_id, position, name, focus) values (nd, new_id, d.position, d.name, d.focus);
    for b in select * from program_blocks where day_id = d.id order by position loop
      nb := gen_random_uuid();
      insert into program_blocks (id, day_id, position, name, kind, rest, rounds)
      values (nb, nd, b.position, b.name, b.kind, b.rest, b.rounds);
      insert into program_items (block_id, position, order_label, exercise_id, alternative_id, notes, prescription)
      select nb, position, order_label, exercise_id, alternative_id, notes, prescription
      from program_items where block_id = b.id;
    end loop;
  end loop;
  return new_id;
end $$;

create or replace function public.copy_program(src text, new_name text default null, for_client uuid default null)
returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_coach() then raise exception 'Solo el entrenador puede copiar programas'; end if;
  if for_client is not null and not public.is_my_client(for_client) then raise exception 'Ese cliente no es tuyo'; end if;
  return public.copy_program_raw(src, new_name, for_client);
end $$;

-- ───────── Asignaciones ya existentes → copia propia del cliente ─────────
-- Cada asignación que apuntaba a una plantilla pasa a su propia copia; los registros
-- (sesiones y series) se reenlazan por posición de día, bloque y ejercicio.
do $$
declare a record; nid text;
begin
  for a in select x.id, x.client_id, x.program_id from assignments x join programs p on p.id = x.program_id where p.client_id is null loop
    nid := public.copy_program_raw(a.program_id, null, a.client_id);
    update set_logs sl set item_id = ni.id
      from session_logs s, program_items oi, program_blocks ob, program_days od,
           program_days nd, program_blocks nb, program_items ni
      where sl.session_log_id = s.id and s.assignment_id = a.id
        and oi.id = sl.item_id and ob.id = oi.block_id and od.id = ob.day_id
        and nd.program_id = nid and nd.position = od.position
        and nb.day_id = nd.id and nb.position = ob.position
        and ni.block_id = nb.id and ni.position = oi.position;
    update session_logs s set day_id = nd.id
      from program_days od, program_days nd
      where s.assignment_id = a.id and od.id = s.day_id and nd.program_id = nid and nd.position = od.position;
    update assignments set program_id = nid where id = a.id;
  end loop;
end $$;

-- ───────── Guardar un programa editado ─────────
-- p = {id?, family, name, sex, level, weeks, description, next_progression, rules[], client_id?,
--      days: [{id, name, focus, blocks: [{id, name, kind, rest, rounds, items: [{id, order_label, exercise_id,
--      alternative_id, notes, prescription}]}]}]}
-- Lo que ya no viene en el JSON se borra. Si un ejercicio borrado tiene series registradas, falla con un aviso.
create or replace function public.save_program(p jsonb) returns text
language plpgsql security invoker set search_path = public as $$
declare
  pid text := coalesce(nullif(p->>'id', ''), 'p_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  d jsonb; b jsonb; it jsonb;
  di int := 0; bi int; ii int;
  day_ids uuid[] := '{}'; block_ids uuid[] := '{}'; item_ids uuid[] := '{}';
  v_day uuid; v_block uuid; v_item uuid;
begin
  if not public.is_coach() then raise exception 'Solo el entrenador puede editar programas'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'El programa necesita un nombre'; end if;

  insert into programs (id, family, name, sex, level, days_per_week, weeks, description, next_progression, rules, client_id, updated_at)
  values (pid, nullif(p->>'family', ''), trim(p->>'name'), nullif(p->>'sex', ''), nullif(p->>'level', ''),
          greatest(jsonb_array_length(coalesce(p->'days', '[]')), 1), greatest(coalesce((p->>'weeks')::int, 4), 1),
          nullif(p->>'description', ''), nullif(p->>'next_progression', ''),
          coalesce(array(select jsonb_array_elements_text(p->'rules')), '{}'), nullif(p->>'client_id', '')::uuid, now())
  on conflict (id) do update set family = excluded.family, name = excluded.name, sex = excluded.sex, level = excluded.level,
    days_per_week = excluded.days_per_week, weeks = excluded.weeks, description = excluded.description,
    next_progression = excluded.next_progression, rules = excluded.rules, updated_at = now();

  for d in select * from jsonb_array_elements(coalesce(p->'days', '[]')) loop
    di := di + 1;
    v_day := coalesce(nullif(d->>'id', '')::uuid, gen_random_uuid());
    day_ids := day_ids || v_day;
    insert into program_days (id, program_id, position, name, focus)
    values (v_day, pid, di, coalesce(nullif(trim(d->>'name'), ''), 'Día ' || di), nullif(d->>'focus', ''))
    on conflict (id) do update set program_id = excluded.program_id, position = excluded.position, name = excluded.name, focus = excluded.focus;
    bi := 0;
    for b in select * from jsonb_array_elements(coalesce(d->'blocks', '[]')) loop
      bi := bi + 1;
      v_block := coalesce(nullif(b->>'id', '')::uuid, gen_random_uuid());
      block_ids := block_ids || v_block;
      insert into program_blocks (id, day_id, position, name, kind, rest, rounds)
      values (v_block, v_day, bi, coalesce(nullif(trim(b->>'name'), ''), 'Bloque ' || bi), coalesce(nullif(b->>'kind', ''), 'fuerza'),
              nullif(b->>'rest', ''), nullif(b->>'rounds', '')::int)
      on conflict (id) do update set day_id = excluded.day_id, position = excluded.position, name = excluded.name,
        kind = excluded.kind, rest = excluded.rest, rounds = excluded.rounds;
      ii := 0;
      for it in select * from jsonb_array_elements(coalesce(b->'items', '[]')) loop
        ii := ii + 1;
        v_item := coalesce(nullif(it->>'id', '')::uuid, gen_random_uuid());
        item_ids := item_ids || v_item;
        insert into program_items (id, block_id, position, order_label, exercise_id, alternative_id, notes, prescription)
        values (v_item, v_block, ii, nullif(it->>'order_label', ''), it->>'exercise_id', nullif(it->>'alternative_id', ''),
                nullif(it->>'notes', ''), coalesce(it->'prescription', '[]'))
        on conflict (id) do update set block_id = excluded.block_id, position = excluded.position, order_label = excluded.order_label,
          exercise_id = excluded.exercise_id, alternative_id = excluded.alternative_id, notes = excluded.notes,
          prescription = excluded.prescription;
      end loop;
    end loop;
  end loop;

  begin
    delete from program_items i using program_blocks bl, program_days dy
      where i.block_id = bl.id and bl.day_id = dy.id and dy.program_id = pid and not (i.id = any(item_ids));
    delete from program_blocks bl using program_days dy
      where bl.day_id = dy.id and dy.program_id = pid and not (bl.id = any(block_ids));
    delete from program_days dy where dy.program_id = pid and not (dy.id = any(day_ids));
  exception when foreign_key_violation then
    raise exception 'No se puede quitar un ejercicio o un día que el cliente ya ha registrado. Cámbialo en lugar de borrarlo, o crea una copia nueva.';
  end;
  return pid;
end $$;

revoke all on function public.copy_program_raw(text, text, uuid) from public, anon, authenticated;
revoke all on function public.copy_program(text, text, uuid) from public, anon;
revoke all on function public.save_program(jsonb) from public, anon;
grant execute on function public.copy_program(text, text, uuid) to authenticated;
grant execute on function public.save_program(jsonb) to authenticated;

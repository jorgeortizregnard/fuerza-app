-- FUERZA · una fila por serie en cada ejercicio
-- · Se quita «vueltas» (program_blocks.rounds): ahora cada ejercicio tiene sus propias series.
-- · program_items.prescription pasa de [{week, sets, reps, rpe, pct1rm, text}]
--   a [{week, series: [{reps, rpe, pct1rm}, ...], text}]: repeticiones e intensidad propias de cada serie.
-- · Los datos actuales se conservan: cada semana se convierte en tantas series iguales como tenía
--   (o como vueltas tenía el bloque si el ejercicio no indicaba series).
-- · Las series ya registradas por los clientes (set_logs) no cambian.

begin;

-- Texto corto: "4x6 @7 · 75%", "10·8·6 @7-8-9" o "10+10"
create or replace function public.fuerza_pres_text(series jsonb) returns text
language sql immutable set search_path = public as $$
  with s as (
    select ord, x->>'reps' reps, x->>'rpe' rpe, x->>'pct1rm' pct
    from jsonb_array_elements(coalesce(series, '[]')) with ordinality t(x, ord)
  ), j as (
    select count(*) n,
      count(distinct coalesce(reps, '–')) nr, min(reps) r1, string_agg(coalesce(reps, '–'), '·' order by ord) rs,
      count(rpe) crpe, count(distinct coalesce(rpe, '–')) nrpe, min(rpe) rpe1, string_agg(coalesce(rpe, '–'), '-' order by ord) rpes,
      count(pct) cpct, count(distinct coalesce(pct, '–')) npct, min(pct) pct1, string_agg(coalesce(pct, '–'), '-' order by ord) pcts
    from s
  )
  select case when n <= 1 then coalesce(r1, '') when nr = 1 then n || 'x' || coalesce(r1, '') else rs end
    || case when crpe = 0 then '' when nrpe = 1 then ' @' || rpe1 else ' @' || rpes end
    || case when cpct = 0 then '' when npct = 1 then ' · ' || pct1 || '%' else ' · ' || pcts || '%' end
  from j;
$$;

-- ───────── Pasar los datos al nuevo formato ─────────
-- Una semana del formato antiguo → n series iguales (n = series, o vueltas del bloque, o 1)
create or replace function pg_temp.a_series(e jsonb, rounds int) returns jsonb language sql immutable as $$
  select case when e ? 'series' then e else (
    select jsonb_build_object('week', (e->>'week')::int, 'series', ser, 'text', public.fuerza_pres_text(ser))
    from (select jsonb_agg(jsonb_build_object('reps', e->'reps', 'rpe', e->'rpe', 'pct1rm', e->'pct1rm')) ser
          from generate_series(1, least(greatest(coalesce(nullif(e->>'sets', '')::int, rounds, 1), 1), 20))) z
  ) end;
$$;

update public.program_items i
set prescription = (
  select coalesce(jsonb_agg(pg_temp.a_series(e, b.rounds) order by ord), '[]'::jsonb)
  from jsonb_array_elements(i.prescription) with ordinality t(e, ord)
)
from public.program_blocks b
where b.id = i.block_id;

-- ───────── Copiar un programa (sin vueltas) ─────────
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
      insert into program_blocks (id, day_id, position, name, kind, rest)
      values (nb, nd, b.position, b.name, b.kind, b.rest);
      insert into program_items (block_id, position, order_label, exercise_id, alternative_id, notes, prescription)
      select nb, position, order_label, exercise_id, alternative_id, notes, prescription
      from program_items where block_id = b.id;
    end loop;
  end loop;
  return new_id;
end $$;

-- ───────── Guardar un programa editado (sin vueltas) ─────────
-- p = {id?, family, name, sex, level, weeks, description, next_progression, rules[], client_id?,
--      days: [{id, name, focus, blocks: [{id, name, kind, rest, items: [{id, order_label, exercise_id,
--      alternative_id, notes, prescription: [{week, series: [{reps, rpe, pct1rm}], text}]}]}]}]}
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
      insert into program_blocks (id, day_id, position, name, kind, rest)
      values (v_block, v_day, bi, coalesce(nullif(trim(b->>'name'), ''), 'Bloque ' || bi), coalesce(nullif(b->>'kind', ''), 'fuerza'),
              nullif(b->>'rest', ''))
      on conflict (id) do update set day_id = excluded.day_id, position = excluded.position, name = excluded.name,
        kind = excluded.kind, rest = excluded.rest;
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

-- ───────── Cargar la base de datos de programas (formato compacto sin vueltas) ─────────
--   p: [[id,familia,nombre,sexo,nivel,dias_semana,semanas,descripcion,progresion_siguiente,[reglas],
--        [[dia_nombre,enfoque,[[bloque_nombre,tipo,descanso,[[orden,ejercicio,alternativa,notas,[semana, ...]]]]]]]]]
--   semana = [[reps,rpe,pct1rm], ...] una entrada por serie. Si un ejercicio trae una sola semana, se repite en todas.
create or replace function public.load_fuerza_seed(data jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  e jsonb; c jsonb; p jsonb; d jsonb; b jsonb; it jsonb;
  di int; bi int; ii int; w int; nweeks int;
  day_id uuid; block_id uuid; item_id uuid;
  presc jsonb; one jsonb; ser jsonb;
  n_e int := 0; n_p int := 0; n_i int := 0;
begin
  for e in select * from jsonb_array_elements(data->'e') loop
    insert into exercises (id,name,pattern,category,laterality,equipment,level,chain,chain_step,intensity_type,core,notes,origin)
    values (e->>0, e->>1, nullif(e->>2,''), nullif(e->>3,''), nullif(e->>4,''), nullif(e->>5,''), (e->>6)::int, nullif(e->>7,''),
            (e->>8)::int, nullif(e->>9,''), nullif(e->>10,''), nullif(e->>11,''), nullif(e->>12,''))
    on conflict (id) do update set name=excluded.name, pattern=excluded.pattern, category=excluded.category, laterality=excluded.laterality,
      equipment=excluded.equipment, level=excluded.level, chain=excluded.chain, chain_step=excluded.chain_step,
      intensity_type=excluded.intensity_type, core=excluded.core, notes=excluded.notes, origin=excluded.origin, updated_at=now();
    n_e := n_e + 1;
  end loop;
  for e in select * from jsonb_array_elements(data->'e') loop
    update exercises set regression_id = nullif(e->>13,''), progression_id = nullif(e->>14,'') where id = e->>0;
  end loop;

  for c in select * from jsonb_array_elements(data->'c') loop
    insert into progression_chains (name, criteria, steps)
    values (c->>0, c->>1, array(select jsonb_array_elements_text(c->2)))
    on conflict (name) do update set criteria=excluded.criteria, steps=excluded.steps;
  end loop;

  for p in select * from jsonb_array_elements(data->'p') loop
    nweeks := (p->>6)::int;
    insert into programs (id,family,name,sex,level,days_per_week,weeks,description,next_progression,rules)
    values (p->>0, p->>1, p->>2, p->>3, p->>4, (p->>5)::int, nweeks, p->>7, nullif(p->>8,''), array(select jsonb_array_elements_text(p->9)))
    on conflict (id) do update set family=excluded.family, name=excluded.name, sex=excluded.sex, level=excluded.level,
      days_per_week=excluded.days_per_week, weeks=excluded.weeks, description=excluded.description,
      next_progression=excluded.next_progression, rules=excluded.rules;
    n_p := n_p + 1;
    di := 0;
    for d in select * from jsonb_array_elements(p->10) loop
      di := di + 1;
      day_id := fuerza_uid((p->>0)||'|dia|'||di);
      insert into program_days (id,program_id,position,name,focus) values (day_id, p->>0, di, d->>0, nullif(d->>1,''))
      on conflict (id) do update set position=excluded.position, name=excluded.name, focus=excluded.focus;
      bi := 0;
      for b in select * from jsonb_array_elements(d->2) loop
        bi := bi + 1;
        block_id := fuerza_uid((p->>0)||'|dia|'||di||'|bloque|'||bi);
        insert into program_blocks (id,day_id,position,name,kind,rest)
        values (block_id, day_id, bi, b->>0, b->>1, nullif(b->>2,''))
        on conflict (id) do update set position=excluded.position, name=excluded.name, kind=excluded.kind, rest=excluded.rest;
        ii := 0;
        for it in select * from jsonb_array_elements(b->3) loop
          ii := ii + 1;
          item_id := fuerza_uid((p->>0)||'|dia|'||di||'|bloque|'||bi||'|item|'||ii);
          presc := '[]'::jsonb;
          for w in 1..nweeks loop
            one := coalesce(it->4->(w-1), it->4->(jsonb_array_length(it->4)-1));
            select coalesce(jsonb_agg(jsonb_build_object('reps', s->0, 'rpe', s->1, 'pct1rm', s->2) order by ord), '[]'::jsonb)
              into ser from jsonb_array_elements(one) with ordinality t(s, ord);
            presc := presc || jsonb_build_object('week', w, 'series', ser, 'text', fuerza_pres_text(ser));
          end loop;
          insert into program_items (id,block_id,position,order_label,exercise_id,alternative_id,notes,prescription)
          values (item_id, block_id, ii, it->>0, it->>1, nullif(it->>2,''), nullif(it->>3,''), presc)
          on conflict (id) do update set position=excluded.position, order_label=excluded.order_label, exercise_id=excluded.exercise_id,
            alternative_id=excluded.alternative_id, notes=excluded.notes, prescription=excluded.prescription;
          n_i := n_i + 1;
        end loop;
      end loop;
    end loop;
  end loop;
  return format('%s ejercicios, %s programas, %s ejercicios de programa', n_e, n_p, n_i);
end $$;

-- ───────── Fuera las vueltas ─────────
alter table public.program_blocks drop column if exists rounds;

revoke all on function public.fuerza_pres_text(jsonb) from public, anon;
grant execute on function public.fuerza_pres_text(jsonb) to authenticated;
revoke all on function public.copy_program_raw(text, text, uuid) from public, anon, authenticated;
revoke all on function public.save_program(jsonb) from public, anon;
grant execute on function public.save_program(jsonb) to authenticated;
revoke all on function public.load_fuerza_seed(jsonb) from public, anon, authenticated;

commit;

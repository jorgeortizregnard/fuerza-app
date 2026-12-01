-- Carga (o actualiza) ejercicios, cadenas y programas desde un JSON compacto.
-- Uso: select public.load_fuerza_seed('<json>'::jsonb);   (el JSON lo genera scripts/generar-seed.mjs → supabase/seed-compacto.json)
-- Idempotente: mismos IDs deterministas que supabase/seed.sql; no pisa los vídeos pegados desde la app.
-- Formato:
--   e: [[id,nombre,patron,categoria,lateralidad,material,nivel,cadena,paso,intensidad,core,notas,origen,regresion,progresion], ...]
--   c: [[nombre,criterio,[pasos]], ...]
--   p: [[id,familia,nombre,sexo,nivel,dias_semana,semanas,descripcion,progresion_siguiente,[reglas],
--        [[dia_nombre,enfoque,[[bloque_nombre,tipo,descanso,vueltas,[[orden,ejercicio,alternativa,notas,[[series,reps,rpe,pct1rm],...]]]]]]]]]
--   Si un ejercicio trae una sola prescripción, se repite en todas las semanas.

create or replace function public.fuerza_uid(k text) returns uuid
language sql immutable set search_path = public, extensions as $$
  select (substr(h,1,8)||'-'||substr(h,9,4)||'-5'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid
  from (select encode(extensions.digest(k,'sha1'),'hex') h) x;
$$;

create or replace function public.load_fuerza_seed(data jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  e jsonb; c jsonb; p jsonb; d jsonb; b jsonb; it jsonb; pr jsonb;
  di int; bi int; ii int; w int; nweeks int;
  day_id uuid; block_id uuid; item_id uuid;
  presc jsonb; one jsonb; txt text;
  n_e int := 0; n_p int := 0; n_i int := 0;
  nz text;
begin
  -- Ejercicios (primero sin enlaces, luego regresión/progresión)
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
        insert into program_blocks (id,day_id,position,name,kind,rest,rounds)
        values (block_id, day_id, bi, b->>0, b->>1, nullif(b->>2,''), (b->>3)::int)
        on conflict (id) do update set position=excluded.position, name=excluded.name, kind=excluded.kind, rest=excluded.rest, rounds=excluded.rounds;
        ii := 0;
        for it in select * from jsonb_array_elements(b->4) loop
          ii := ii + 1;
          item_id := fuerza_uid((p->>0)||'|dia|'||di||'|bloque|'||bi||'|item|'||ii);
          presc := '[]'::jsonb;
          for w in 1..nweeks loop
            one := case when jsonb_array_length(it->4) = 1 then it->4->0 else it->4->(w-1) end;
            if one is null then one := it->4->(jsonb_array_length(it->4)-1); end if;
            -- texto: "4x6 @7 · 75%" o "10+10"
            nz := case when (one->>2) is null then null
                       when (one->>2)::numeric = trunc((one->>2)::numeric) then trunc((one->>2)::numeric)::text
                       else (one->>2)::numeric::text end;
            txt := case when one->>0 is not null then (one->>0)||'x'||(one->>1) else one->>1 end
                   || coalesce(' @'||nz, '') || coalesce(' · '||(one->>3)||'%', '');
            presc := presc || jsonb_build_object('week', w, 'sets', (one->>0)::int, 'reps', one->>1,
                       'rpe', (one->>2)::numeric, 'pct1rm', (one->>3)::numeric, 'text', txt);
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

revoke all on function public.load_fuerza_seed(jsonb) from public, anon, authenticated;
revoke all on function public.fuerza_uid(text) from public, anon, authenticated;

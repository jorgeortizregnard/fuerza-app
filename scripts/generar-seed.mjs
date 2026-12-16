// Genera supabase/seed.sql a partir de data/fuerza-programas.json
// Uso: node scripts/generar-seed.mjs
// Es idempotente: los IDs de días, bloques y ejercicios del programa son deterministas,
// así que se puede volver a ejecutar tras editar los programas sin romper el historial.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const data = JSON.parse(readFileSync(new URL('../data/fuerza-programas.json', import.meta.url), 'utf8'));

const q = (v) => (v === null || v === undefined || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const n = (v) => (v === null || v === undefined || v === '' ? 'null' : Number(v));
const arr = (a) => `array[${(a || []).map(q).join(',')}]::text[]`;
const uid = (...parts) => {
  const h = createHash('sha1').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// Una semana de la base de datos → una entrada por serie (n = series, o vueltas del bloque, o 1)
const seriesOf = (r, vueltas) => Array.from({ length: Math.min(Math.max(r.series ?? vueltas ?? 1, 1), 20) }, () => ({ reps: r.reps ?? null, rpe: r.rpe ?? null, pct1rm: r.pct1rm ?? null }));
// Mismo texto corto que la app y que fuerza_pres_text: "4x6 @7 · 75%", "10·8·6 @7-8-9" o "10+10"
const join = (ser, k, sep) => {
  const v = ser.map((x) => x[k]);
  if (v.every((x) => x == null)) return null;
  const t = v.map((x) => (x == null ? '–' : String(x)));
  return t.every((x) => x === t[0]) ? t[0] : t.join(sep);
};
const presText = (ser) => {
  const reps = ser.length <= 1 ? ser[0]?.reps ?? '' : ser.every((x) => x.reps === ser[0].reps) ? `${ser.length}x${ser[0].reps ?? ''}` : ser.map((x) => x.reps ?? '–').join('·');
  const rpe = join(ser, 'rpe', '-'), pct = join(ser, 'pct1rm', '-');
  return reps + (rpe ? ` @${rpe}` : '') + (pct ? ` · ${pct}%` : '');
};

const out = ['-- Generado por scripts/generar-seed.mjs. No editar a mano.', 'begin;', 'set constraints all deferred;'];

// Ejercicios (no se pisa el video_url si ya se ha rellenado desde la app)
for (const e of data.ejercicios) {
  out.push(`insert into public.exercises (id,name,pattern,category,laterality,equipment,level,chain,chain_step,intensity_type,core,notes,origin,video_url,regression_id,progression_id)
values (${q(e.id)},${q(e.nombre)},${q(e.patron)},${q(e.categoria)},${q(e.lateralidad)},${q(e.material)},${n(e.nivel)},${q(e.cadena)},${n(e.paso)},${q(e.intensidad)},${q(e.core)},${q(e.notas)},${q(e.origen)},${q(e.video_url)},${q(e.regresion)},${q(e.progresion)})
on conflict (id) do update set name=excluded.name,pattern=excluded.pattern,category=excluded.category,laterality=excluded.laterality,equipment=excluded.equipment,level=excluded.level,chain=excluded.chain,chain_step=excluded.chain_step,intensity_type=excluded.intensity_type,core=excluded.core,notes=excluded.notes,origin=excluded.origin,video_url=coalesce(nullif(excluded.video_url,''),public.exercises.video_url),regression_id=excluded.regression_id,progression_id=excluded.progression_id,updated_at=now();`);
}

for (const c of data.cadenas) {
  out.push(`insert into public.progression_chains (name,criteria,steps) values (${q(c.nombre)},${q(c.criterio)},${arr(c.pasos)})
on conflict (name) do update set criteria=excluded.criteria, steps=excluded.steps;`);
}

for (const p of data.programas) {
  out.push(`insert into public.programs (id,family,name,sex,level,days_per_week,weeks,description,next_progression,rules)
values (${q(p.id)},${q(p.programa)},${q(p.nombre)},${q(p.sexo)},${q(p.nivel)},${n(p.dias_semana)},${n(p.semanas)},${q(p.descripcion)},${q(p.progresion_siguiente)},${arr(p.reglas)})
on conflict (id) do update set family=excluded.family,name=excluded.name,sex=excluded.sex,level=excluded.level,days_per_week=excluded.days_per_week,weeks=excluded.weeks,description=excluded.description,next_progression=excluded.next_progression,rules=excluded.rules;`);
  const dayIds = [], blockIds = [], itemIds = [];
  p.dias.forEach((d, di) => {
    const dayId = uid(p.id, 'dia', di + 1);
    dayIds.push(dayId);
    out.push(`insert into public.program_days (id,program_id,position,name,focus) values ('${dayId}',${q(p.id)},${di + 1},${q(d.nombre)},${q(d.enfoque)})
on conflict (id) do update set position=excluded.position,name=excluded.name,focus=excluded.focus;`);
    d.bloques.forEach((b, bi) => {
      const blockId = uid(p.id, 'dia', di + 1, 'bloque', bi + 1);
      blockIds.push(blockId);
      out.push(`insert into public.program_blocks (id,day_id,position,name,kind,rest) values ('${blockId}','${dayId}',${bi + 1},${q(b.nombre)},${q(b.tipo)},${q(b.descanso)})
on conflict (id) do update set position=excluded.position,name=excluded.name,kind=excluded.kind,rest=excluded.rest;`);
      b.items.forEach((it, ii) => {
        const itemId = uid(p.id, 'dia', di + 1, 'bloque', bi + 1, 'item', ii + 1);
        itemIds.push(itemId);
        const presc = it.prescripcion.map((r) => { const series = seriesOf(r, b.vueltas); return { week: r.semana, series, text: presText(series) }; });
        out.push(`insert into public.program_items (id,block_id,position,order_label,exercise_id,alternative_id,notes,prescription) values ('${itemId}','${blockId}',${ii + 1},${q(it.orden)},${q(it.ejercicio_id)},${q(it.alternativa)},${q(it.notas)},${q(JSON.stringify(presc))}::jsonb)
on conflict (id) do update set position=excluded.position,order_label=excluded.order_label,exercise_id=excluded.exercise_id,alternative_id=excluded.alternative_id,notes=excluded.notes,prescription=excluded.prescription;`);
      });
    });
  });
}

out.push('commit;');
writeFileSync(new URL('../supabase/seed.sql', import.meta.url), out.join('\n') + '\n');
// Versión compacta para cargar con: select public.load_fuerza_seed('<json>'::jsonb);
const pres = (it, vueltas) => {
  const ps = it.prescripcion.map((r) => seriesOf(r, vueltas).map((x) => [x.reps, x.rpe, x.pct1rm]));
  return ps.every((x) => JSON.stringify(x) === JSON.stringify(ps[0])) ? [ps[0]] : ps;
};
const compact = {
  e: data.ejercicios.map((e) => [e.id, e.nombre, e.patron, e.categoria, e.lateralidad, e.material, e.nivel, e.cadena, e.paso, e.intensidad, e.core, e.notas, e.origen, e.regresion, e.progresion]),
  c: data.cadenas.map((c) => [c.nombre, c.criterio, c.pasos]),
  p: data.programas.map((p) => [p.id, p.programa, p.nombre, p.sexo, p.nivel, p.dias_semana, p.semanas, p.descripcion, p.progresion_siguiente, p.reglas,
    p.dias.map((d) => [d.nombre, d.enfoque, d.bloques.map((b) => [b.nombre, b.tipo, b.descanso, b.items.map((it) => [it.orden, it.ejercicio_id, it.alternativa, it.notas, pres(it, b.vueltas)])])])])
};
writeFileSync(new URL('../supabase/seed-compacto.json', import.meta.url), JSON.stringify(compact));
console.log(`seed.sql: ${data.ejercicios.length} ejercicios, ${data.cadenas.length} cadenas, ${data.programas.length} programas`);

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getExercises, getProfile, getProgram, saveProgram } from '../../lib/api';
import type { Exercise, FullProgram, Prescription, ProgramBlock, ProgramDay, ProgramItem, SetPlan } from '../../lib/types';
import { DAY_LETTERS, fitWeeks, presText } from '../../lib/util';
import { ErrorBox, Icon, Loading, useLoad } from '../../components/ui';
import { ExercisePicker } from './ExerciseForm';

const KINDS = [
  { id: 'movilidad', label: 'Movilidad' }, { id: 'calentamiento', label: 'Calentamiento' },
  { id: 'fuerza', label: 'Fuerza' }, { id: 'accesorios', label: 'Accesorios y core' }
];
const uid = () => crypto.randomUUID();
const blankPres = (weeks: number): Prescription[] =>
  fitWeeks([{ week: 1, series: Array.from({ length: 3 }, () => ({ reps: '10', rpe: 7, pct1rm: null })), text: '' }], weeks);
const newItem = (weeks: number, label: string): ProgramItem => ({
  id: uid(), block_id: '', position: 0, order_label: label, exercise_id: '', alternative_id: null, notes: null, prescription: blankPres(weeks)
});
const newBlock = (n: number): ProgramBlock => ({ id: uid(), day_id: '', position: n, name: `BLOQUE ${n}`, kind: 'fuerza', rest: "2'", items: [] });
const newDay = (n: number): ProgramDay => ({
  id: uid(), program_id: '', position: n, name: `DÍA ${DAY_LETTERS[n - 1] ?? n} — FULL BODY`, focus: null,
  blocks: [{ ...newBlock(1), name: 'MOVILIDAD', kind: 'movilidad', rest: null }, { ...newBlock(2), name: 'BLOQUE 1', kind: 'fuerza' }]
});
const blankProgram = (): FullProgram => ({
  id: '', family: '', name: '', sex: null, level: null, days_per_week: 1, weeks: 4, description: null,
  next_progression: null, rules: [], archived: false, client_id: null, days: [newDay(1)]
});

function move<T>(arr: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export default function ProgramEditor() {
  const { id } = useParams();
  const isNew = !id || id === 'nuevo';
  const nav = useNavigate();
  const ex = useLoad(() => getExercises(), []);
  const src = useLoad(async () => {
    if (isNew) return { prog: blankProgram(), clientName: null as string | null };
    const prog = structuredClone(await getProgram(id!));
    const clientName = prog.client_id ? (await getProfile(prog.client_id)).full_name : null;
    return { prog, clientName };
  }, [id]);
  const [p, setP] = useState<FullProgram | null>(null);
  const [dirty, setDirty] = useState(false);
  const [dayIx, setDayIx] = useState(0);
  const [week, setWeek] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [picker, setPicker] = useState<{ b: number; i: number; alt?: boolean } | null>(null);
  const [exList, setExList] = useState<Exercise[]>([]);

  useEffect(() => { if (src.data) { setP(src.data.prog); setDirty(false); setDayIx(0); } }, [src.data]);
  useEffect(() => { if (ex.data) setExList([...ex.data.values()]); }, [ex.data]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const exName = useMemo(() => new Map(exList.map((e) => [e.id, e])), [exList]);
  if (src.error) return <ErrorBox error={src.error} />;
  if (!p || !ex.data) return <Loading />;

  const update = (fn: (draft: FullProgram) => void) => {
    setP((cur) => { const next = structuredClone(cur!); fn(next); return next; });
    setDirty(true); setSaved(false);
  };
  const day = p.days[Math.min(dayIx, p.days.length - 1)];
  const di = p.days.indexOf(day);
  const missing = p.days.flatMap((d) => d.blocks.flatMap((b) => b.items)).filter((it) => !it.exercise_id).length;
  const back = p.client_id ? `/panel/cliente/${p.client_id}` : '/panel/biblioteca';

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const clean: FullProgram = { ...p, days: p.days.map((d) => ({ ...d, blocks: d.blocks.map((b) => ({ ...b, items: b.items.map((it) => ({ ...it, prescription: fitWeeks(it.prescription, p.weeks) })) })) })) };
      const newId = await saveProgram(clean);
      setDirty(false); setSaved(true);
      if (isNew) nav(`/panel/programas/${newId}`, { replace: true });
      else src.reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  /** Cambia la prescripción de un ejercicio en la semana que se está viendo */
  const editSeries = (b: number, i: number, fn: (series: SetPlan[]) => void) => update((d) => {
    const it = d.days[di].blocks[b].items[i];
    it.prescription = fitWeeks(it.prescription, d.weeks);
    const pr = it.prescription[week - 1];
    fn(pr.series);
    pr.text = presText(pr.series);
  });
  const setField = (b: number, i: number, s: number, k: keyof SetPlan, v: string) => editSeries(b, i, (series) => {
    if (k === 'reps') series[s].reps = v.trim() || null;
    else series[s][k] = v.trim() === '' ? null : Number(v.replace(',', '.'));
  });

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Link to={back} className="back" aria-label="Volver">{Icon.back}</Link>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div className="eyebrow">{p.client_id ? `Programa de ${src.data?.clientName || 'cliente'}` : isNew ? 'Nuevo programa' : 'Plantilla'}</div>
          <h1 className="h2" style={{ margin: 0 }}>{p.name || 'Sin nombre'}</h1>
        </div>
        <span className="muted mini">{dirty ? 'Cambios sin guardar' : saved ? 'Guardado ✓' : ''}</span>
        <button className="btn btn-primary" disabled={busy || !dirty || !p.name.trim() || missing > 0} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar programa'}
        </button>
      </div>
      {p.client_id && <div className="alert">Estás editando la copia de este cliente. La plantilla original no cambia.</div>}
      {missing > 0 && <div className="alert">Falta elegir el ejercicio en {missing} {missing === 1 ? 'fila' : 'filas'}.</div>}
      <ErrorBox error={err} />

      <section className="card stack">
        <div className="grid2">
          <div className="field"><label htmlFor="pn">Nombre</label>
            <input id="pn" value={p.name} onChange={(e) => update((d) => { d.name = e.target.value; })} placeholder="Mujer · 3 días · Nivel base" /></div>
          <div className="field"><label htmlFor="pf">Familia</label>
            <input id="pf" value={p.family ?? ''} onChange={(e) => update((d) => { d.family = e.target.value; })} placeholder="Programa 1 · Mujer" /></div>
          <div className="field"><label htmlFor="ps">Para</label>
            <select id="ps" value={p.sex ?? ''} onChange={(e) => update((d) => { d.sex = e.target.value || null; })}>
              <option value="">Cualquiera</option><option value="Mujer">Mujer</option><option value="Hombre">Hombre</option>
            </select></div>
          <div className="field"><label htmlFor="pl">Nivel</label>
            <input id="pl" value={p.level ?? ''} onChange={(e) => update((d) => { d.level = e.target.value; })} placeholder="Base, Intermedio, Avanzado…" /></div>
          <div className="field"><label htmlFor="pw">Semanas</label>
            <input id="pw" type="number" min={1} max={12} value={p.weeks} onChange={(e) => {
              const w = Math.max(1, Math.min(12, Number(e.target.value) || 1));
              update((d) => { d.weeks = w; for (const dd of d.days) for (const b of dd.blocks) for (const it of b.items) it.prescription = fitWeeks(it.prescription, w); });
              if (week > w) setWeek(w);
            }} /></div>
          <div className="field"><label>Días por semana</label><input value={p.days.length} disabled /></div>
        </div>
        <div className="field"><label htmlFor="pd">Descripción</label>
          <textarea id="pd" value={p.description ?? ''} onChange={(e) => update((d) => { d.description = e.target.value; })} /></div>
        <div className="field"><label htmlFor="pp">Cuándo progresar</label>
          <input id="pp" value={p.next_progression ?? ''} onChange={(e) => update((d) => { d.next_progression = e.target.value; })} placeholder="Ej.: si hace 4x6 dominadas @8 → dominada lastrada" /></div>
      </section>

      <section className="card stack">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="weektabs" style={{ flex: 1 }}>
            {p.days.map((d, i) => (
              <button key={d.id} className="weektab" aria-pressed={i === di} onClick={() => setDayIx(i)}>Día {DAY_LETTERS[i] ?? i + 1}</button>
            ))}
            {p.days.length < 6 && <button className="weektab" onClick={() => { update((d) => { d.days.push(newDay(d.days.length + 1)); }); setDayIx(p.days.length); }}>+ Día</button>}
          </div>
        </div>
        <div className="grid2">
          <div className="field"><label htmlFor="dn">Nombre del día</label>
            <input id="dn" value={day.name} onChange={(e) => update((d) => { d.days[di].name = e.target.value; })} /></div>
          <div className="field"><label htmlFor="dfo">Enfoque</label>
            <input id="dfo" list="dl-focus" value={day.focus ?? ''} onChange={(e) => update((d) => { d.days[di].focus = e.target.value || null; })} placeholder="Dominante rodilla" /></div>
        </div>
        <datalist id="dl-focus"><option value="Dominante rodilla" /><option value="Dominante cadera" /><option value="Mixto" /></datalist>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost sm" disabled={di === 0} onClick={() => { update((d) => { d.days = move(d.days, di, -1); }); setDayIx(di - 1); }}>← Mover</button>
          <button className="btn btn-ghost sm" disabled={di === p.days.length - 1} onClick={() => { update((d) => { d.days = move(d.days, di, 1); }); setDayIx(di + 1); }}>Mover →</button>
          <button className="btn btn-ghost sm" onClick={() => { update((d) => { const c = structuredClone(d.days[di]); c.id = uid(); c.blocks.forEach((b) => { b.id = uid(); b.items.forEach((it) => { it.id = uid(); }); }); d.days.splice(di + 1, 0, c); }); setDayIx(di + 1); }}>Duplicar día</button>
          <button className="btn btn-danger sm" disabled={p.days.length === 1} onClick={() => {
            if (!confirmDelete(`¿Quitar el día ${DAY_LETTERS[di]}?`)) return;
            update((d) => { d.days.splice(di, 1); }); setDayIx(Math.max(0, di - 1));
          }}>Quitar día</button>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="flabel">Series y cargas de la</span>
          <div className="weektabs">
            {Array.from({ length: p.weeks }, (_, i) => i + 1).map((w) => (
              <button key={w} className="weektab" aria-pressed={w === week} onClick={() => setWeek(w)}>Semana {w}</button>
            ))}
          </div>
          {week < p.weeks && (
            <button className="btn btn-ghost sm" onClick={() => update((d) => {
              for (const b of d.days[di].blocks) for (const it of b.items) {
                it.prescription = fitWeeks(it.prescription, d.weeks);
                const src = it.prescription[week - 1];
                for (let w = week; w < d.weeks; w++) it.prescription[w] = { ...src, week: w + 1, series: src.series.map((x) => ({ ...x })) };
              }
            })}>Copiar semana {week} a las siguientes</button>
          )}
        </div>

        {day.blocks.map((b, bi) => (
          <div key={b.id} className="ed-block">
            <div className="ed-block-head">
              <input className="ed-in grow" value={b.name} aria-label="Nombre del bloque" onChange={(e) => update((d) => { d.days[di].blocks[bi].name = e.target.value; })} />
              <select className="ed-in" value={b.kind} aria-label="Tipo de bloque" onChange={(e) => update((d) => { d.days[di].blocks[bi].kind = e.target.value; })}>
                {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
              <label className="ed-rest">Descanso
                <input className="ed-in w-s" value={b.rest ?? ''} placeholder="2'" aria-label="Descanso" onChange={(e) => update((d) => { d.days[di].blocks[bi].rest = e.target.value || null; })} />
              </label>
              <span className="ed-tools">
                <button className="icon-btn" aria-label="Subir bloque" disabled={bi === 0} onClick={() => update((d) => { d.days[di].blocks = move(d.days[di].blocks, bi, -1); })}>↑</button>
                <button className="icon-btn" aria-label="Bajar bloque" disabled={bi === day.blocks.length - 1} onClick={() => update((d) => { d.days[di].blocks = move(d.days[di].blocks, bi, 1); })}>↓</button>
                <button className="icon-btn danger" aria-label="Quitar bloque" onClick={() => { if (confirmDelete(`¿Quitar «${b.name}»?`)) update((d) => { d.days[di].blocks.splice(bi, 1); }); }}>✕</button>
              </span>
            </div>
            {b.items.map((it, ii) => {
              const pr = it.prescription.find((x) => x.week === week) ?? it.prescription[it.prescription.length - 1];
              const series = pr?.series ?? [];
              return (
                <div key={it.id} className="ed-item-wrap">
                  <div className="ed-item">
                    <input className="ed-in ed-order" value={it.order_label ?? ''} aria-label="Orden" onChange={(e) => update((d) => { d.days[di].blocks[bi].items[ii].order_label = e.target.value; })} />
                    <button className={`ed-ex${it.exercise_id ? '' : ' empty'}`} onClick={() => setPicker({ b: bi, i: ii })}>
                      {it.exercise_id ? exName.get(it.exercise_id)?.name ?? it.exercise_id : 'Elegir ejercicio…'}
                    </button>
                    <span className="ed-tools">
                      <button className="icon-btn" aria-label="Subir" disabled={ii === 0} onClick={() => update((d) => { const bl = d.days[di].blocks[bi]; bl.items = move(bl.items, ii, -1); })}>↑</button>
                      <button className="icon-btn" aria-label="Bajar" disabled={ii === b.items.length - 1} onClick={() => update((d) => { const bl = d.days[di].blocks[bi]; bl.items = move(bl.items, ii, 1); })}>↓</button>
                      <button className="icon-btn danger" aria-label="Quitar ejercicio" onClick={() => update((d) => { d.days[di].blocks[bi].items.splice(ii, 1); })}>✕</button>
                    </span>
                  </div>
                  <div className="ed-sets">
                    <div className="ed-set ed-set-head muted mini"><span>Serie</span><span>Reps</span><span>RPE</span><span>%1RM</span><span /></div>
                    {series.map((st, si) => (
                      <div key={si} className="ed-set">
                        <span className="ed-set-n">{si + 1}</span>
                        <input className="ed-in" value={st.reps ?? ''} placeholder="10" aria-label={`Repeticiones serie ${si + 1}`} onChange={(e) => setField(bi, ii, si, 'reps', e.target.value)} />
                        <input className="ed-in" inputMode="decimal" value={st.rpe ?? ''} placeholder="–" aria-label={`RPE serie ${si + 1}`} onChange={(e) => setField(bi, ii, si, 'rpe', e.target.value)} />
                        <input className="ed-in" inputMode="decimal" value={st.pct1rm ?? ''} placeholder="–" aria-label={`%1RM serie ${si + 1}`} onChange={(e) => setField(bi, ii, si, 'pct1rm', e.target.value)} />
                        <button className="icon-btn danger" aria-label={`Quitar serie ${si + 1}`} disabled={series.length === 1} onClick={() => editSeries(bi, ii, (ss) => { ss.splice(si, 1); })}>✕</button>
                      </div>
                    ))}
                    <button className="linkish" style={{ alignSelf: 'flex-start' }} disabled={series.length >= 20}
                      onClick={() => editSeries(bi, ii, (ss) => { ss.push({ ...(ss[ss.length - 1] ?? { reps: '10', rpe: null, pct1rm: null }) }); })}>+ Serie</button>
                  </div>
                  <div className="ed-sub">
                    <button className="linkish" onClick={() => setPicker({ b: bi, i: ii, alt: true })}>
                      Alternativa: {it.alternative_id ? exName.get(it.alternative_id)?.name ?? it.alternative_id : 'ninguna'}
                    </button>
                    <input className="ed-in grow" value={it.notes ?? ''} placeholder="Indicación técnica para el cliente" aria-label="Indicación"
                      onChange={(e) => update((d) => { d.days[di].blocks[bi].items[ii].notes = e.target.value || null; })} />
                  </div>
                </div>
              );
            })}
            <button className="btn btn-ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => {
              const label = b.kind === 'movilidad' ? `M${b.items.length + 1}` : b.kind === 'calentamiento' ? `C${b.items.length + 1}`
                : `${day.blocks.filter((x, j) => j <= bi && (x.kind === 'fuerza' || x.kind === 'accesorios')).length}${String.fromCharCode(65 + b.items.length)}.`;
              update((d) => { d.days[di].blocks[bi].items.push(newItem(d.weeks, label)); });
              setPicker({ b: bi, i: b.items.length });
            }}>+ Ejercicio</button>
          </div>
        ))}
        <button className="btn btn-ghost" onClick={() => update((d) => { d.days[di].blocks.push(newBlock(d.days[di].blocks.length + 1)); })}>+ Bloque</button>
      </section>

      {picker && (
        <ExercisePicker
          all={exList}
          title={picker.alt ? 'Ejercicio alternativo' : 'Elegir ejercicio'}
          allowNone={picker.alt}
          current={picker.alt ? day.blocks[picker.b]?.items[picker.i]?.alternative_id : day.blocks[picker.b]?.items[picker.i]?.exercise_id}
          onClose={() => setPicker(null)}
          onPick={(eid, created) => {
            if (created) setExList((l) => [...l.filter((x) => x.id !== created.id), created]);
            update((d) => {
              const it = d.days[di].blocks[picker.b].items[picker.i];
              if (!it) return;
              if (picker.alt) it.alternative_id = eid;
              else if (eid) {
                it.exercise_id = eid;
                const e = created ?? exName.get(eid);
                if (!it.notes && e?.notes) it.notes = e.notes;
              }
            });
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}

function confirmDelete(msg: string) {
  return typeof window === 'undefined' ? true : window.confirm(msg);
}

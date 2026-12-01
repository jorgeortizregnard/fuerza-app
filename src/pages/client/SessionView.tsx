import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useClient } from './ClientApp';
import { deleteSet, finishSession, findSession, getOrCreateSession, listSetLogs, saveSet } from '../../lib/api';
import type { ProgramBlock, ProgramItem, SessionLog, SetLog } from '../../lib/types';
import { DAY_LETTERS, dayTitle, FEELINGS, isLoggable, presFor, round25, setCount } from '../../lib/util';
import { ErrorBox, Icon, Loading, PresChips, Sheet, Video, useLoad } from '../../components/ui';

type Row = { kg: string; reps: string; rpe: string; done: boolean };
const key = (itemId: string, n: number) => `${itemId}:${n}`;

export default function SessionView() {
  const { week: w, dayId } = useParams();
  const week = Number(w);
  const nav = useNavigate();
  const { data, reload } = useClient();
  const { assignment: a, program: p, exercises, orm } = data;
  const day = p?.days.find((d) => d.id === dayId);

  const [session, setSession] = useState<SessionLog | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [alt, setAlt] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [finishing, setFinishing] = useState(false);

  // Sesión actual + histórico de series para "la última vez"
  const loaded = useLoad(async () => {
    if (!a || !day) return { session: null, sets: [] as SetLog[], prev: [] as SetLog[] };
    const s = await findSession(a, week, day.id);
    const others = data.logs.filter((l) => l.id !== s?.id).map((l) => l.id);
    const [sets, prev] = await Promise.all([s ? listSetLogs([s.id]) : Promise.resolve([]), listSetLogs(others)]);
    return { session: s, sets, prev };
  }, [a?.id, day?.id, week]);

  useEffect(() => {
    if (!loaded.data) return;
    setSession(loaded.data.session);
    const r: Record<string, Row> = {};
    const al: Record<string, boolean> = {};
    for (const s of loaded.data.sets) {
      r[key(s.item_id, s.set_number)] = { kg: s.kg?.toString() ?? '', reps: s.reps ?? '', rpe: s.rpe?.toString() ?? '', done: s.done };
      const item = day?.blocks.flatMap((b) => b.items).find((i) => i.id === s.item_id);
      if (item && s.exercise_id !== item.exercise_id) al[s.item_id] = true;
    }
    setRows(r);
    setAlt(al);
  }, [loaded.data, day]);

  // Última vez que hizo cada ejercicio (mejor serie de la sesión más reciente)
  const lastTime = useMemo(() => {
    const m = new Map<string, string>();
    const sessionsById = new Map(data.logs.map((l) => [l.id, l]));
    const sorted = [...(loaded.data?.prev ?? [])].filter((s) => s.kg != null).sort((x, y) =>
      (sessionsById.get(y.session_log_id)?.started_at ?? '').localeCompare(sessionsById.get(x.session_log_id)?.started_at ?? ''));
    for (const s of sorted) if (!m.has(s.exercise_id)) m.set(s.exercise_id, `${s.kg} kg × ${s.reps ?? '?'}`);
    return m;
  }, [loaded.data, data.logs]);

  if (!a || !p || !day) return <main><div className="card">Sesión no encontrada.</div></main>;
  if (loaded.loading && !loaded.data) return <Loading />;

  const done = Boolean(session?.completed_at);
  const exId = (it: ProgramItem) => (alt[it.id] && it.alternative_id ? it.alternative_id : it.exercise_id);

  async function ensureSession(): Promise<SessionLog> {
    if (session) return session;
    const s = await getOrCreateSession(a!, week, day!.id);
    setSession(s);
    return s;
  }

  async function toggleSet(it: ProgramItem, n: number) {
    const k = key(it.id, n);
    const cur = rows[k] ?? { kg: '', reps: presFor(it, week)?.reps ?? '', rpe: '', done: false };
    const nextRow = { ...cur, done: !cur.done };
    setRows((r) => ({ ...r, [k]: nextRow }));
    try {
      const s = await ensureSession();
      if (!nextRow.done && !cur.kg && !cur.rpe) {
        await deleteSet(s.id, it.id, n);
      } else {
        await saveSet({
          session_log_id: s.id, item_id: it.id, exercise_id: exId(it), set_number: n,
          kg: cur.kg ? Number(cur.kg.replace(',', '.')) : null, reps: cur.reps || null,
          rpe: cur.rpe ? Number(cur.rpe.replace(',', '.')) : null, done: nextRow.done
        });
      }
      setErr(null);
    } catch (e) {
      setErr(e);
      setRows((r) => ({ ...r, [k]: cur }));
    }
  }

  const edit = (it: ProgramItem, n: number, field: 'kg' | 'reps' | 'rpe', v: string) => {
    const k = key(it.id, n);
    setRows((r) => ({ ...r, [k]: { ...(r[k] ?? { kg: '', reps: presFor(it, week)?.reps ?? '', rpe: '', done: false }), [field]: v } }));
  };

  // Progreso
  const allSets = day.blocks.flatMap((b) => b.items.map((it) => (isLoggable(b) ? setCount(b, presFor(it, week)) : 1))).reduce((x, y) => x + y, 0);
  const doneSets = Object.entries(rows).filter(([k, r]) => r.done && day.blocks.some((b) => b.items.some((i) => k.startsWith(i.id + ':')))).length;

  return (
    <>
      <header className="topbar">
        <button className="back" onClick={() => nav(-1)} aria-label="Volver">{Icon.back}</button>
        <h1>Día {DAY_LETTERS[day.position - 1]}</h1>
        <span className="tag">Semana {week}</span>
      </header>
      <main style={{ paddingBottom: 180 }}>
        <div>
          <div className="eyebrow">{p.name}</div>
          <div className="h2">{dayTitle(day.name)}</div>
        </div>
        {done && (
          <section className="card stack">
            <div className="row"><span className="pill pill-ok">{Icon.check} Sesión completada</span></div>
            {session?.feedback && <p style={{ margin: 0 }}><b>Tu comentario:</b> {session.feedback}</p>}
            {session?.coach_reply && <div className="reply"><b>Tu entrenador:</b> {session.coach_reply}</div>}
          </section>
        )}
        <ErrorBox error={err ?? loaded.error} />

        {day.blocks.map((b) => (
          <BlockView key={b.id} b={b} rows={rows} open={open} setOpen={setOpen}
            exName={(it) => exercises.get(exId(it))?.name ?? exId(it)}
            renderItem={(it) => {
              const ex = exercises.get(exId(it));
              const pres = presFor(it, week);
              const one = a.intensity_mode === 'pct1rm' ? orm.get(exId(it)) : undefined;
              const kgTarget = one && pres?.pct1rm ? round25((one.kg * pres.pct1rm) / 100) : null;
              const n = isLoggable(b) ? setCount(b, pres) : 0;
              const altEx = it.alternative_id ? exercises.get(it.alternative_id) : undefined;
              return (
                <div className="ex-body">
                  <Video ex={ex} />
                  {ex?.notes && <p className="mini" style={{ margin: 0 }}><b>Técnica:</b> {ex.notes}</p>}
                  {it.notes && it.notes !== ex?.notes && <div className="note-coach"><b>Nota del entrenador:</b> {it.notes}</div>}
                  {lastTime.get(exId(it)) && <div className="muted mini">Última vez: {lastTime.get(exId(it))}</div>}
                  {n > 0 && (
                    <table className="sets">
                      <thead><tr><th>Serie</th><th>Kg</th><th>Reps</th><th>RPE</th><th /></tr></thead>
                      <tbody>
                        {Array.from({ length: n }, (_, i) => i + 1).map((sn) => {
                          const r = rows[key(it.id, sn)] ?? { kg: '', reps: pres?.reps ?? '', rpe: '', done: false };
                          return (
                            <tr key={sn}>
                              <td className="num" style={{ fontWeight: 700 }}>{sn}</td>
                              <td><input inputMode="decimal" placeholder={kgTarget ? String(kgTarget) : '–'} value={r.kg} onChange={(e) => edit(it, sn, 'kg', e.target.value)} aria-label={`Kg serie ${sn}`} /></td>
                              <td><input value={r.reps} onChange={(e) => edit(it, sn, 'reps', e.target.value)} aria-label={`Repeticiones serie ${sn}`} /></td>
                              <td><input inputMode="decimal" placeholder={pres?.rpe ? String(pres.rpe) : '–'} value={r.rpe} onChange={(e) => edit(it, sn, 'rpe', e.target.value)} aria-label={`RPE serie ${sn}`} /></td>
                              <td><button className="tick" aria-pressed={r.done} aria-label={`Marcar serie ${sn}`} onClick={() => toggleSet(it, sn)}>{r.done && Icon.check}</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                  {n === 0 && (
                    <button className={`btn ${rows[key(it.id, 1)]?.done ? 'btn-ghost' : 'btn-primary'}`} onClick={() => toggleSet(it, 1)}>
                      {rows[key(it.id, 1)]?.done ? '✓ Hecho' : 'Marcar como hecho'}
                    </button>
                  )}
                  {altEx && (
                    <div className="ex-actions">
                      <button className="btn btn-ghost" onClick={() => setAlt((s) => ({ ...s, [it.id]: !s[it.id] }))}>
                        {alt[it.id] ? `Volver a ${exercises.get(it.exercise_id)?.name}` : `Cambiar a ${altEx.name}`}
                      </button>
                    </div>
                  )}
                </div>
              );
            }}
            presOf={(it) => {
              const pres = presFor(it, week);
              const one = a.intensity_mode === 'pct1rm' ? orm.get(exId(it)) : undefined;
              return { pres, kg: one && pres?.pct1rm ? round25((one.kg * pres.pct1rm) / 100) : null };
            }}
          />
        ))}
      </main>

      <div className="sticky-cta">
        <div className="in">
          <div className="progress-line"><span>Progreso</span><span className="num">{doneSets}/{allSets} series</span></div>
          <div className="bar" style={{ marginBottom: 10 }}><i style={{ width: `${allSets ? (doneSets / allSets) * 100 : 0}%`, background: 'var(--grad)' }} /></div>
          <button className="btn btn-primary btn-block" onClick={() => setFinishing(true)}>{done ? 'Editar valoración' : 'Terminar sesión'}</button>
        </div>
      </div>

      {finishing && (
        <FinishSheet session={session} onClose={() => setFinishing(false)} onSave={async (rpe, feeling, fb) => {
          const s = await ensureSession();
          await finishSession(s.id, rpe, feeling, fb);
          setFinishing(false);
          reload();
          nav('/app');
        }} />
      )}
    </>
  );
}

function BlockView({ b, rows, open, setOpen, exName, renderItem, presOf }: {
  b: ProgramBlock; rows: Record<string, Row>; open: string | null; setOpen: (id: string | null) => void;
  exName: (it: ProgramItem) => string; renderItem: (it: ProgramItem) => JSX.Element;
  presOf: (it: ProgramItem) => { pres: ReturnType<typeof presFor>; kg: number | null };
}) {
  return (
    <section className="block">
      <div className="blockhead">
        <span className="kind-tag">{b.kind}</span>
        <div style={{ fontWeight: 700 }}>{b.name}</div>
      </div>
      {b.items.map((it) => {
        const { pres, kg } = presOf(it);
        const n = isLoggable(b) ? setCount(b, pres) : 1;
        const doneN = Array.from({ length: n }, (_, i) => rows[key(it.id, i + 1)]?.done).filter(Boolean).length;
        const isOpen = open === it.id;
        return (
          <div key={it.id} className="card ex">
            <button className="ex-head" onClick={() => setOpen(isOpen ? null : it.id)} aria-expanded={isOpen}>
              <span className="ex-idx">{it.order_label?.replace('.', '')}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="ex-name">{exName(it)}</span>
                <PresChips p={pres} kgTarget={kg} />
              </span>
              <span className="ex-check">
                {doneN === n ? <span className="pill pill-ok">{Icon.check}</span> : doneN > 0 ? <span className="pill pill-warn num">{doneN}/{n}</span> : null}
              </span>
            </button>
            {isOpen && renderItem(it)}
          </div>
        );
      })}
    </section>
  );
}

function FinishSheet({ session, onClose, onSave }: {
  session: SessionLog | null; onClose: () => void; onSave: (rpe: number | null, feeling: number | null, fb: string) => Promise<void>;
}) {
  const [rpe, setRpe] = useState<number | null>(session?.session_rpe ?? null);
  const [feeling, setFeeling] = useState<number | null>(session?.feeling ?? null);
  const [fb, setFb] = useState(session?.feedback ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Sheet onClose={onClose}>
      <div className="h2">¿Cómo ha ido?</div>
      <div className="label">Esfuerzo de la sesión (RPE)</div>
      <div className="scale">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
          <button key={v} aria-pressed={rpe === v} onClick={() => setRpe(v)}>{v}</button>
        ))}
      </div>
      <div className="label">¿Cómo te has sentido?</div>
      <div className="faces">
        {FEELINGS.map((f, i) => (
          <button key={f} aria-pressed={feeling === i + 1} onClick={() => setFeeling(i + 1)}>{f}</button>
        ))}
      </div>
      <div className="label">Comentario para tu entrenador</div>
      <textarea value={fb} onChange={(e) => setFb(e.target.value)} placeholder="Molestias, cargas, dudas sobre algún ejercicio…" />
      <ErrorBox error={err} />
      <button className="btn btn-primary btn-block" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await onSave(rpe, feeling, fb); } catch (e) { setErr(e); setBusy(false); }
      }}>{busy ? 'Guardando…' : 'Guardar y terminar'}</button>
    </Sheet>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useClient } from './ClientApp';
import { findSession, listSetLogs } from '../../lib/api';
import { enqueue, isOffline, readLocal, writeLocal } from '../../lib/outbox';
import type { ProgramBlock, ProgramItem, SessionLog, SetLog } from '../../lib/types';
import { DAY_LETTERS, dayTitle, FEELINGS, fmtRest, isLoggable, parseRest, presFor, round25, setCount } from '../../lib/util';
import { ErrorBox, Icon, Loading, PresChips, Sheet, Video, useLoad } from '../../components/ui';

/** auto = valor sugerido (lo de la última vez o el objetivo), aún sin tocar por el cliente */
type Row = { kg: string; reps: string; rpe: string; done: boolean; auto?: boolean };
type Draft = { rows: Record<string, Row>; alt: Record<string, boolean> };
type Timer = { endAt: number; total: number };
const key = (itemId: string, n: number) => `${itemId}:${n}`;
const num = (v: string) => (v ? Number(v.replace(',', '.')) : null);

export default function SessionView() {
  const { week: w, dayId } = useParams();
  const week = Number(w);
  const nav = useNavigate();
  const { data, reload } = useClient();
  const { assignment: a, program: p, exercises, orm } = data;
  const day = p?.days.find((d) => d.id === dayId);
  const draftKey = a && day ? `fuerza:draft:${a.id}:${week}:${day.id}` : '';

  const [session, setSession] = useState<SessionLog | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [alt, setAlt] = useState<Record<string, boolean>>({});
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [timer, setTimer] = useState<Timer | null>(null);
  const audio = useRef<AudioContext | null>(null);

  // Sesión actual + histórico de series para "la última vez". Sin conexión usamos lo guardado en el móvil.
  const loaded = useLoad(async () => {
    if (!a || !day) return { session: null, sets: [] as SetLog[], prev: [] as SetLog[] };
    const prevKey = `fuerza:prev:${a.id}`;
    const local = data.logs.find((l) => l.week === week && l.day_id === day.id) ?? null;
    try {
      if (isOffline()) throw new Error('offline');
      const s = (await findSession(a, week, day.id)) ?? local;
      const others = data.logs.filter((l) => l.id !== s?.id && l.id !== local?.id).map((l) => l.id);
      const [sets, prev] = await Promise.all([s ? listSetLogs([s.id]).catch(() => []) : Promise.resolve([]), listSetLogs(others)]);
      writeLocal(prevKey, prev);
      return { session: s, sets, prev };
    } catch {
      return { session: local, sets: [] as SetLog[], prev: readLocal<SetLog[]>(prevKey, []) };
    }
  }, [a?.id, day?.id, week]);

  useEffect(() => {
    if (!loaded.data || !day) return;
    setSession(loaded.data.session);
    const r: Record<string, Row> = {};
    const al: Record<string, boolean> = {};
    for (const s of loaded.data.sets) {
      r[key(s.item_id, s.set_number)] = { kg: s.kg?.toString() ?? '', reps: s.reps ?? '', rpe: s.rpe?.toString() ?? '', done: s.done };
      const item = day.blocks.flatMap((b) => b.items).find((i) => i.id === s.item_id);
      if (item && s.exercise_id !== item.exercise_id) al[s.item_id] = true;
    }
    // Lo apuntado en este móvil manda: puede que aún no haya llegado al servidor
    const draft = readLocal<Draft | null>(draftKey, null);
    setRows({ ...r, ...draft?.rows });
    setAlt({ ...al, ...draft?.alt });
    setReady(true);
  }, [loaded.data, day, draftKey]);

  useEffect(() => {
    if (ready && draftKey) writeLocal(draftKey, { rows, alt });
  }, [rows, alt, ready, draftKey]);

  // Pantalla encendida durante la sesión (si el móvil lo permite)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const req = async () => {
      try {
        const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        if (wl && document.visibilityState === 'visible') lock = await wl.request('screen');
      } catch { /* no disponible */ }
    };
    void req();
    document.addEventListener('visibilitychange', req);
    return () => {
      document.removeEventListener('visibilitychange', req);
      void lock?.release().catch(() => {});
    };
  }, []);

  // Series de la última sesión en la que hizo cada ejercicio
  const lastSets = useMemo(() => {
    const m = new Map<string, SetLog[]>();
    const started = new Map(data.logs.map((l) => [l.id, l.started_at]));
    const bySession = new Map<string, SetLog[]>();
    for (const s of loaded.data?.prev ?? []) {
      if (s.kg == null && !s.reps) continue;
      const k = `${s.session_log_id}|${s.exercise_id}`;
      bySession.set(k, [...(bySession.get(k) ?? []), s]);
    }
    const groups = [...bySession.values()].sort((x, y) =>
      (started.get(y[0].session_log_id) ?? '').localeCompare(started.get(x[0].session_log_id) ?? ''));
    for (const g of groups) if (!m.has(g[0].exercise_id)) m.set(g[0].exercise_id, [...g].sort((x, y) => x.set_number - y.set_number));
    return m;
  }, [loaded.data, data.logs]);

  if (!a || !p || !day) return <main><div className="card">Sesión no encontrada.</div></main>;
  if (!ready) return loaded.error ? <main><ErrorBox error={loaded.error} /></main> : <Loading />;

  const done = Boolean(session?.completed_at);
  const exId = (it: ProgramItem) => (alt[it.id] && it.alternative_id ? it.alternative_id : it.exercise_id);
  const kgTargetOf = (it: ProgramItem) => {
    const pres = presFor(it, week);
    const one = a.intensity_mode === 'pct1rm' ? orm.get(exId(it)) : undefined;
    return one && pres?.pct1rm ? round25((one.kg * pres.pct1rm) / 100) : null;
  };

  /** Fila sugerida: el objetivo de kg del programa o lo que hizo la última vez */
  function suggested(it: ProgramItem, n: number): Row {
    const pres = presFor(it, week);
    const prev = lastSets.get(exId(it));
    const ps = prev?.find((s) => s.set_number === n) ?? prev?.[prev.length - 1];
    const target = kgTargetOf(it);
    const presReps = pres?.reps?.trim() ?? '';
    return {
      kg: target != null ? String(target) : ps?.kg != null ? String(ps.kg) : '',
      reps: /^\d+$/.test(presReps) ? presReps : ps?.reps ?? presReps,
      rpe: '',
      done: false,
      auto: true
    };
  }
  const rowOf = (it: ProgramItem, n: number) => rows[key(it.id, n)] ?? suggested(it, n);

  function ensureSession(): SessionLog {
    if (session) return session;
    // La sesión se crea en el móvil con su propio id y se envía cuando haya conexión
    const s: SessionLog = {
      id: crypto.randomUUID(), assignment_id: a!.id, client_id: a!.client_id, week, day_id: day!.id,
      started_at: new Date().toISOString(), completed_at: null, session_rpe: null, feeling: null,
      feedback: null, coach_reply: null, coach_seen_at: null
    };
    enqueue({ kind: 'session', row: { id: s.id, assignment_id: s.assignment_id, client_id: s.client_id, week, day_id: s.day_id, started_at: s.started_at } });
    setSession(s);
    return s;
  }

  function persist(it: ProgramItem, n: number, r: Row) {
    const s = ensureSession();
    enqueue({
      kind: 'set',
      row: { session_log_id: s.id, item_id: it.id, exercise_id: exId(it), set_number: n, kg: num(r.kg), reps: r.reps || null, rpe: num(r.rpe), done: r.done }
    });
  }

  function startRest(b: ProgramBlock) {
    const secs = parseRest(b.rest);
    if (!secs) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    } catch { /* sin sonido */ }
    setTimer({ endAt: Date.now() + secs * 1000, total: secs });
  }

  function toggleSet(b: ProgramBlock, it: ProgramItem, n: number) {
    const k = key(it.id, n);
    const cur = rowOf(it, n);
    if (cur.done) {
      // Desmarcar: si no había cambiado nada de lo sugerido, se borra y vuelve a la sugerencia
      const sug = suggested(it, n);
      if (cur.kg === sug.kg && cur.reps === sug.reps && !cur.rpe) {
        setRows((r) => { const { [k]: _, ...rest } = r; return rest; });
        if (session) enqueue({ kind: 'delSet', session_log_id: session.id, item_id: it.id, set_number: n });
      } else {
        const next = { ...cur, done: false };
        setRows((r) => ({ ...r, [k]: next }));
        persist(it, n, next);
      }
      return;
    }
    const next = { ...cur, done: true, auto: false };
    setRows((r) => ({ ...r, [k]: next }));
    persist(it, n, next);
    // Descanso: en bloques de varios ejercicios (A1/A2) se descansa al terminar la vuelta
    const last = b.items[b.items.length - 1];
    if (isLoggable(b) && (b.items.length === 1 || it.id === last.id)) startRest(b);
  }

  const edit = (it: ProgramItem, n: number, field: 'kg' | 'reps' | 'rpe', v: string) => {
    const next = { ...rowOf(it, n), [field]: v, auto: false };
    setRows((r) => ({ ...r, [key(it.id, n)]: next }));
    if (next.done) persist(it, n, next); // corregir una serie ya hecha también se guarda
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
      <main style={{ paddingBottom: timer ? 270 : 180 }}>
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

        {day.blocks.map((b) => (
          <BlockView key={b.id} b={b} rows={rows} open={open} setOpen={setOpen} onRest={() => startRest(b)}
            exName={(it) => exercises.get(exId(it))?.name ?? exId(it)}
            renderItem={(it) => {
              const ex = exercises.get(exId(it));
              const pres = presFor(it, week);
              const kgTarget = kgTargetOf(it);
              const n = isLoggable(b) ? setCount(b, pres) : 0;
              const altEx = it.alternative_id ? exercises.get(it.alternative_id) : undefined;
              const prev = lastSets.get(exId(it));
              const anyAuto = Array.from({ length: n }, (_, i) => rowOf(it, i + 1)).some((r) => r.auto && (r.kg || r.reps));
              return (
                <div className="ex-body">
                  <Video ex={ex} />
                  {ex?.notes && <p className="mini" style={{ margin: 0 }}><b>Técnica:</b> {ex.notes}</p>}
                  {it.notes && it.notes !== ex?.notes && <div className="note-coach"><b>Nota del entrenador:</b> {it.notes}</div>}
                  {prev && <div className="muted mini">Última vez: {prev.map((s) => `${s.kg ?? '–'} kg × ${s.reps ?? '?'}`).join(' · ')}</div>}
                  {n > 0 && (
                    <table className="sets">
                      <thead><tr><th>Serie</th><th>Kg</th><th>Reps</th><th>RPE</th><th /></tr></thead>
                      <tbody>
                        {Array.from({ length: n }, (_, i) => i + 1).map((sn) => {
                          const r = rowOf(it, sn);
                          const cls = r.auto ? 'auto' : undefined;
                          return (
                            <tr key={sn}>
                              <td className="num" style={{ fontWeight: 700 }}>{sn}</td>
                              <td><input className={cls} inputMode="decimal" placeholder={kgTarget ? String(kgTarget) : '–'} value={r.kg} onChange={(e) => edit(it, sn, 'kg', e.target.value)} aria-label={`Kg serie ${sn}`} /></td>
                              <td><input className={cls} value={r.reps} onChange={(e) => edit(it, sn, 'reps', e.target.value)} aria-label={`Repeticiones serie ${sn}`} /></td>
                              <td><input inputMode="decimal" placeholder={pres?.rpe ? String(pres.rpe) : '–'} value={r.rpe} onChange={(e) => edit(it, sn, 'rpe', e.target.value)} aria-label={`RPE serie ${sn}`} /></td>
                              <td><button className="tick" aria-pressed={r.done} aria-label={`Marcar serie ${sn}`} onClick={() => toggleSet(b, it, sn)}>{r.done && Icon.check}</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                  {anyAuto && (
                    <div className="muted mini">
                      {kgTarget != null ? 'Kg calculados con tu 1RM.' : 'Rellenado con lo de la última vez.'} Cámbialo si hoy haces otra cosa y marca ✓.
                    </div>
                  )}
                  {n === 0 && (
                    <button className={`btn ${rows[key(it.id, 1)]?.done ? 'btn-ghost' : 'btn-primary'}`} onClick={() => toggleSet(b, it, 1)}>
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
            presOf={(it) => ({ pres: presFor(it, week), kg: kgTargetOf(it) })}
          />
        ))}
      </main>

      <div className="sticky-cta">
        <div className="in">
          {timer && <RestTimer timer={timer} audio={audio.current} onChange={setTimer} />}
          <div className="progress-line"><span>Progreso</span><span className="num">{doneSets}/{allSets} series</span></div>
          <div className="bar" style={{ marginBottom: 10 }}><i style={{ width: `${allSets ? (doneSets / allSets) * 100 : 0}%`, background: 'var(--grad)' }} /></div>
          <button className="btn btn-primary btn-block" onClick={() => setFinishing(true)}>{done ? 'Editar valoración' : 'Terminar sesión'}</button>
        </div>
      </div>

      {finishing && (
        <FinishSheet session={session} onClose={() => setFinishing(false)} onSave={async (rpe, feeling, fb) => {
          const s = ensureSession();
          const completed_at = s.completed_at ?? new Date().toISOString();
          enqueue({ kind: 'finish', id: s.id, completed_at, session_rpe: rpe, feeling, feedback: fb || null });
          setSession({ ...s, completed_at, session_rpe: rpe, feeling, feedback: fb || null });
          setFinishing(false);
          setTimer(null);
          reload();
          nav('/app');
        }} />
      )}
    </>
  );
}

/** Cuenta atrás del descanso. Usa la hora de fin, así sigue siendo exacta si el móvil se bloquea. */
function RestTimer({ timer, audio, onChange }: { timer: Timer; audio: AudioContext | null; onChange: (t: Timer | null) => void }) {
  const [now, setNow] = useState(Date.now());
  const rang = useRef(false);
  useEffect(() => {
    rang.current = false;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [timer.endAt]);
  const left = Math.max(0, Math.ceil((timer.endAt - now) / 1000));
  useEffect(() => {
    if (left > 0 || rang.current) return;
    rang.current = true;
    try { navigator.vibrate?.([250, 120, 250]); } catch { /* sin vibración */ }
    try {
      if (audio) {
        for (const [t, f] of [[0, 880], [0.25, 880], [0.5, 1320]] as const) {
          const o = audio.createOscillator();
          const g = audio.createGain();
          o.frequency.value = f;
          g.gain.setValueAtTime(0.25, audio.currentTime + t);
          g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.2);
          o.connect(g).connect(audio.destination);
          o.start(audio.currentTime + t);
          o.stop(audio.currentTime + t + 0.2);
        }
      }
    } catch { /* sin sonido */ }
    const id = setTimeout(() => onChange(null), 6000);
    return () => clearTimeout(id);
  }, [left, audio, onChange]);
  const add = (s: number) => onChange({ endAt: Math.max(Date.now() + 1000, timer.endAt + s * 1000), total: Math.max(timer.total + s, 1) });
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className={`rest-timer${left === 0 ? ' over' : ''}`} role="timer" aria-live={left === 0 ? 'assertive' : 'off'}>
      <div className="rest-main">
        <span className="eyebrow">{left === 0 ? '¡Descanso terminado!' : 'Descanso'}</span>
        <b className="num">{left === 0 ? 'A por la siguiente' : `${mm}:${ss}`}</b>
      </div>
      {left > 0 && (
        <div className="rest-actions">
          <button className="btn btn-ghost" onClick={() => add(-15)} aria-label="Quitar 15 segundos">−15</button>
          <button className="btn btn-ghost" onClick={() => add(15)} aria-label="Añadir 15 segundos">+15</button>
          <button className="btn btn-ghost" onClick={() => onChange(null)}>Saltar</button>
        </div>
      )}
      <div className="bar"><i style={{ width: `${Math.min(100, (left / timer.total) * 100)}%` }} /></div>
    </div>
  );
}

function BlockView({ b, rows, open, setOpen, onRest, exName, renderItem, presOf }: {
  b: ProgramBlock; rows: Record<string, Row>; open: string | null; setOpen: (id: string | null) => void; onRest: () => void;
  exName: (it: ProgramItem) => string; renderItem: (it: ProgramItem) => JSX.Element;
  presOf: (it: ProgramItem) => { pres: ReturnType<typeof presFor>; kg: number | null };
}) {
  return (
    <section className="block">
      <div className="blockhead">
        <span className="kind-tag">{b.kind}</span>
        <div style={{ fontWeight: 700 }}>{b.name}</div>
        {parseRest(b.rest) > 0 && (
          <button className="rest-tag" onClick={onRest} aria-label={`Empezar descanso de ${fmtRest(b.rest)}`}>
            {Icon.timer} Descanso {fmtRest(b.rest)}
          </button>
        )}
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

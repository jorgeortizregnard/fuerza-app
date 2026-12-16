import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  addOneRepMax, assignProgram, getExercises, getIntake, getOneRepMaxes, getProfile, getProgram, listAssignments,
  listClientSessions, listPrograms, listSetLogs, listWeights, markSessionSeen, replyToSession, setClientActive, updateAssignment
} from '../../lib/api';
import Progress from '../../components/Progress';
import { fetchCycle, type CycleData } from '../../lib/cycle';
import type { FullProgram, SessionLog, SetLog } from '../../lib/types';
import { age, currentWeek, cyclePhase, cycleStatusLabel, PHASES, type CyclePhaseId, DAY_LETTERS, dayTitle, FEELINGS, fmtDate, GOALS, PARQ, todayISO, WEEKDAYS } from '../../lib/util';
import { ErrorBox, Icon, Loading, useLoad } from '../../components/ui';

export default function ClientDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useLoad(async () => {
    const [profile, intake, assignments, programs, sessions, orm, exercises, cycle, weights] = await Promise.all([
      getProfile(id!), getIntake(id!), listAssignments(id!), listPrograms(), listClientSessions(id!, 100), getOneRepMaxes(id!), getExercises(),
      fetchCycle(id!, 14).catch(() => ({ settings: null, daily: [] })),
      listWeights(id!).catch(() => [])
    ]);
    const active = assignments.find((a) => a.status === 'active') ?? null;
    const programIds = [...new Set(sessions.map((s) => s.assignment_id).map((aid) => assignments.find((a) => a.id === aid)?.program_id).filter(Boolean) as string[])];
    if (active && !programIds.includes(active.program_id)) programIds.push(active.program_id);
    const progs = new Map<string, FullProgram>();
    for (const pid of programIds) progs.set(pid, await getProgram(pid));
    const sets = await listSetLogs(sessions.map((s) => s.id));
    return { profile, intake, assignments, active, programs, sessions, orm, exercises, cycle, weights, progs, sets };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const d = data!;
  const i = d.intake;
  const activeProg = d.active ? d.progs.get(d.active.program_id) : undefined;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <Link to="/panel" className="back" aria-label="Volver">{Icon.back}</Link>
        <h1 className="h2" style={{ flex: 1 }}>{d.profile.full_name || d.profile.email}</h1>
        <Link to={`/panel/mensajes/${d.profile.id}`} className="btn btn-primary" style={{ padding: '8px 14px' }}>Mensajes</Link>
        <button className="btn btn-ghost" style={{ padding: '8px 14px' }} onClick={async () => { await setClientActive(d.profile.id, !d.profile.active); reload(); }}>
          {d.profile.active ? 'Dar de baja' : 'Reactivar'}
        </button>
      </div>

      <div className="coach-grid two">
        <div className="stack" style={{ gap: 16 }}>
          <section className="card stack">
            <div className="eyebrow">Registro inicial</div>
            {!i ? <p className="muted">Todavía no ha completado el registro.</p> : (
              <>
                <dl className="kv">
                  <dt>Correo</dt><dd>{d.profile.email}</dd>
                  <dt>Edad</dt><dd>{age(i.birth_date) ?? '—'} años ({fmtDate(i.birth_date, { day: 'numeric', month: 'short', year: 'numeric' })})</dd>
                  <dt>Sexo</dt><dd style={{ textTransform: 'capitalize' }}>{i.sex ?? '—'}</dd>
                  <dt>Altura · peso</dt><dd>{i.height_cm} cm · {i.weight_kg} kg</dd>
                  {d.weights.length > 0 && <><dt>Peso anotado</dt><dd>{d.weights.map((w) => `${fmtDate(w.measured_on)}: ${Number(w.weight_kg).toLocaleString('es-ES')} kg`).join(' · ')}</dd></>}
                  <dt>Experiencia</dt><dd>{i.years_experience} años · {i.used_weights ? 'ha usado pesas' : 'no ha usado pesas'}</dd>
                  <dt>Días</dt><dd>{WEEKDAYS.filter((w) => i.available_days.includes(w.id)).map((w) => w.short).join(' · ')} ({i.available_days.length})</dd>
                  <dt>Objetivos</dt><dd>{GOALS.filter((g) => i.goals.includes(g.id)).map((g) => g.label).join(', ')}{i.goals_other ? ` · ${i.goals_other}` : ''}</dd>
                  <dt>PAR-Q</dt><dd>{i.parq_flag ? <span className="pill pill-hot">Revisar con médico</span> : <span className="pill pill-ok">Apto</span>}</dd>
                </dl>
                {i.parq_flag && (
                  <div className="alert">
                    Respondió «Sí» a:
                    <ul className="cues" style={{ marginTop: 6 }}>{PARQ.filter((_, k) => i.parq[`q${k + 1}`]).map((q) => <li key={q}>{q}</li>)}</ul>
                  </div>
                )}
              </>
            )}
          </section>

          {i?.sex === 'mujer' && <CycleCoachCard cycle={d.cycle} />}

          <AssignCard clientId={d.profile.id} sex={i?.sex ?? null} days={i?.available_days.length ?? 0} programs={d.programs} active={d.active} activeProg={activeProg} onDone={reload} />

          {d.active && activeProg && (
            <OrmCard clientId={d.profile.id} program={activeProg} orm={d.orm} exercises={d.exercises} onDone={reload} />
          )}
        </div>

        <section className="stack" style={{ gap: 12 }}>
          <div className="eyebrow">Progreso</div>
          <Progress sets={d.sets} sessions={d.sessions} program={activeProg ?? null} exercises={d.exercises} assignmentId={d.active?.id} you={false} />
        </section>
        <section className="card">
          <div className="eyebrow" style={{ marginBottom: 6 }}>Sesiones y feedback</div>
          {d.sessions.length === 0 && <p className="muted">Aún no ha registrado ninguna sesión.</p>}
          {d.sessions.map((s) => {
            const a = d.assignments.find((x) => x.id === s.assignment_id);
            const prog = a ? d.progs.get(a.program_id) : undefined;
            return <SessionRow key={s.id} s={s} prog={prog} sets={d.sets.filter((x) => x.session_log_id === s.id)} exName={(eid) => d.exercises.get(eid)?.name ?? eid} onChange={reload} />;
          })}
        </section>
      </div>
    </div>
  );
}

function AssignCard({ clientId, sex, days, programs, active, activeProg, onDone }: {
  clientId: string; sex: string | null; days: number; programs: Awaited<ReturnType<typeof listPrograms>>;
  active: Awaited<ReturnType<typeof listAssignments>>[number] | null; activeProg?: FullProgram; onDone: () => void;
}) {
  const suggested = programs.filter((p) => !sex || sex === 'otro' || p.sex?.toLowerCase() === sex);
  const others = programs.filter((p) => !suggested.includes(p));
  const [editing, setEditing] = useState(!active);
  const [pid, setPid] = useState(activeProg?.source_program_id ?? suggested.find((p) => p.days_per_week <= Math.max(days, 2))?.id ?? programs[0]?.id ?? '');
  const [start, setStart] = useState(todayISO());
  const [mode, setMode] = useState<'rpe' | 'pct1rm'>(active?.intensity_mode ?? 'rpe');
  const [notes, setNotes] = useState(active?.coach_notes ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const sel = programs.find((p) => p.id === pid);

  return (
    <section className="card stack">
      <div className="eyebrow">Programa</div>
      {active && activeProg && !editing && (
        <>
          <div className="h2" style={{ fontSize: 18 }}>{activeProg.name}</div>
          <dl className="kv">
            <dt>Inicio</dt><dd>{fmtDate(active.start_date, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
            <dt>Semana</dt><dd>{currentWeek(active, activeProg.weeks) || 'Aún no empieza'} de {activeProg.weeks}</dd>
            <dt>Intensidad</dt><dd>{active.intensity_mode === 'pct1rm' ? '%1RM (con kg calculados)' : 'RPE'}</dd>
            {active.coach_notes && <><dt>Nota</dt><dd>{active.coach_notes}</dd></>}
          </dl>
          <div className="ex-actions">
            <Link className="btn btn-primary" to={`/panel/programas/${active.program_id}`}>Ajustar su programa</Link>
            <button className="btn btn-ghost" onClick={() => setEditing(true)}>Cambiar programa</button>
            <button className="btn btn-ghost" onClick={async () => {
              await updateAssignment(active.id, { intensity_mode: active.intensity_mode === 'rpe' ? 'pct1rm' : 'rpe' });
              onDone();
            }}>Usar {active.intensity_mode === 'rpe' ? '%1RM' : 'RPE'}</button>
          </div>
        </>
      )}
      {editing && (
        <>
          <div className="field">
            <label htmlFor="prog">Programa</label>
            <select id="prog" value={pid} onChange={(e) => setPid(e.target.value)}>
              <optgroup label="Recomendados">{suggested.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
              {others.length > 0 && <optgroup label="Otros">{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
            </select>
          </div>
          {sel && <p className="muted mini" style={{ margin: 0 }}>{sel.description}</p>}
          {sel && days > 0 && days < sel.days_per_week && <div className="alert">Este programa es de {sel.days_per_week} días y el cliente marcó {days} disponibles.</div>}
          <div className="grid2">
            <div className="field"><label htmlFor="st">Fecha de inicio</label><input id="st" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="md">Intensidad</label>
              <select id="md" value={mode} onChange={(e) => setMode(e.target.value as 'rpe' | 'pct1rm')}>
                <option value="rpe">RPE</option>
                <option value="pct1rm">%1RM (calcula kg)</option>
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="nt">Mensaje para el cliente (opcional)</label><textarea id="nt" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: Empezamos suave, prioriza la técnica." /></div>
          <ErrorBox error={err} />
          <div className="ex-actions">
            {active && <button className="btn btn-ghost" onClick={() => setEditing(false)}>Cancelar</button>}
            <button className="btn btn-primary" disabled={busy || !pid} onClick={async () => {
              setBusy(true);
              try { await assignProgram(clientId, pid, start, mode, notes); setEditing(false); onDone(); }
              catch (e) { setErr(e); } finally { setBusy(false); }
            }}>{busy ? 'Asignando…' : active ? 'Asignar nuevo programa' : 'Asignar programa'}</button>
          </div>
          <p className="muted mini" style={{ margin: 0 }}>El cliente recibe su propia copia: podrás ajustarla sin tocar la plantilla.{active ? ' El programa actual se cerrará; su historial se conserva.' : ''}</p>
        </>
      )}
    </section>
  );
}

function OrmCard({ clientId, program, orm, exercises, onDone }: {
  clientId: string; program: FullProgram; orm: Awaited<ReturnType<typeof getOneRepMaxes>>;
  exercises: Awaited<ReturnType<typeof getExercises>>; onDone: () => void;
}) {
  // Ejercicios del programa que se prescriben con %1RM
  const ids = useMemo(() => {
    const s = new Set<string>();
    for (const d of program.days) for (const b of d.blocks) for (const it of b.items) if (it.prescription.some((p) => p.series.some((x) => x.pct1rm))) s.add(it.exercise_id);
    return [...s];
  }, [program]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!ids.length) return null;
  return (
    <section className="card stack">
      <div className="eyebrow">1RM del cliente</div>
      <p className="muted mini" style={{ margin: 0 }}>Con el modo %1RM, la app le muestra los kg objetivo de cada serie redondeados a 2,5 kg. Cuando sus series estiman un 1RM mayor (tabla de la NSCA), la app lo sube sola; para bajarlo, guarda aquí un valor nuevo.</p>
      {ids.map((eid) => (
        <div key={eid} className="row">
          <div style={{ flex: 1 }} className="mini"><b>{exercises.get(eid)?.name ?? eid}</b>{orm.get(eid) && <div className="muted">Actual: {orm.get(eid)!.kg} kg · {fmtDate(orm.get(eid)!.tested_on)}{orm.get(eid)!.source === 'estimated' ? ' · estimado por la app (NSCA)' : ''}</div>}</div>
          <input className="orm-in num" inputMode="decimal" placeholder="kg" value={vals[eid] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [eid]: e.target.value }))}
            aria-label={`1RM ${exercises.get(eid)?.name}`} />
        </div>
      ))}
      <button className="btn btn-primary" disabled={busy || !Object.values(vals).some(Boolean)} onClick={async () => {
        setBusy(true);
        for (const [eid, v] of Object.entries(vals)) if (Number(v.replace(',', '.')) > 0) await addOneRepMax(clientId, eid, Number(v.replace(',', '.')));
        setVals({}); setBusy(false); onDone();
      }}>Guardar 1RM</button>
    </section>
  );
}

function SessionRow({ s, prog, sets, exName, onChange }: { s: SessionLog; prog?: FullProgram; sets: SetLog[]; exName: (id: string) => string; onChange: () => void }) {
  const day = prog?.days.find((d) => d.id === s.day_id);
  const [reply, setReply] = useState(s.coach_reply ?? '');
  const [busy, setBusy] = useState(false);
  const unseen = s.completed_at && !s.coach_seen_at;
  const byEx = new Map<string, SetLog[]>();
  for (const x of sets) byEx.set(x.exercise_id, [...(byEx.get(x.exercise_id) ?? []), x]);

  return (
    <details className="sess" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && unseen) markSessionSeen(s.id); }}>
      <summary>
        <div className="session" style={{ width: 'auto' }}><div className={`letter`} style={s.completed_at ? { background: 'var(--ok-soft)', color: 'var(--ok)' } : { background: 'var(--warn-soft)', color: 'var(--warn)' }}>{day ? DAY_LETTERS[day.position - 1] : '·'}</div></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>Semana {s.week} · {day ? dayTitle(day.name) : ''}</div>
          <div className="muted mini">
            {s.completed_at ? fmtDate(s.completed_at) : 'Sin terminar'}{s.session_rpe ? ` · RPE ${s.session_rpe}` : ''}{s.feeling ? ` · ${FEELINGS[s.feeling - 1]}` : ''}{s.cycle_phase ? ` · ${phaseName(s.cycle_phase)}` : ''}
          </div>
          {s.feedback && <div className="mini" style={{ marginTop: 2 }}>“{s.feedback}”</div>}
        </div>
        {unseen && <span className="pill pill-today">Nuevo</span>}
      </summary>
      <div className="stack" style={{ marginTop: 10 }}>
        {byEx.size === 0 ? <div className="muted mini">Sin series registradas.</div> : (
          <table className="tbl mini">
            <thead><tr><th>Ejercicio</th><th>Series (kg × reps @RPE)</th></tr></thead>
            <tbody>
              {[...byEx.entries()].map(([eid, xs]) => (
                <tr key={eid}><td>{exName(eid)}</td><td className="num">{xs.map((x) => x.kg != null ? `${x.kg}×${x.reps ?? '?'}${x.rpe ? ` @${x.rpe}` : ''}` : (x.done ? '✓' : '·')).join('  ·  ')}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="field">
          <label>Respuesta al cliente</label>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Buen trabajo; la próxima semana sube 2,5 kg en la goblet…" />
        </div>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={async () => {
          setBusy(true); await replyToSession(s.id, reply); setBusy(false); onChange();
        }}>{busy ? 'Enviando…' : 'Enviar respuesta'}</button>
      </div>
    </details>
  );
}

const phaseName = (tag: string) => PHASES[tag as CyclePhaseId]?.name ?? cycleStatusLabel(tag);

/** Ciclo de la clienta: lo que ha decidido compartir, fase estimada y síntomas recientes */
function CycleCoachCard({ cycle }: { cycle: CycleData }) {
  const s = cycle.settings;
  const status = s ? s.status ?? 'ciclo' : null;
  const ph = s && status === 'ciclo' ? cyclePhase(s) : null;
  const days = cycle.daily.filter((x) => x.symptoms?.length || x.bleeding);
  return (
    <section className="card stack">
      <div className="eyebrow">Ciclo menstrual</div>
      {!status ? <p className="muted" style={{ margin: 0 }}>No ha indicado nada sobre su ciclo.</p> : (
        <dl className="kv">
          <dt>Comparte</dt><dd>{cycleStatusLabel(status)}</dd>
          {status === 'ciclo' && (
            <>
              <dt>Hoy</dt><dd>{ph ? ph.late ? `Regla retrasada ${ph.overdueDays} d (día ${ph.day})` : `${PHASES[ph.phase].name} · día ${ph.day} de ${ph.len}` : 'Sin fecha de última regla'}</dd>
              {s?.last_period_start && <><dt>Última regla</dt><dd>{fmtDate(s.last_period_start)} · ciclo de {s.cycle_length} d</dd></>}
            </>
          )}
        </dl>
      )}
      {status && status !== 'no_compartir' && (
        days.length === 0 ? <div className="muted mini">Sin síntomas anotados en las últimas 2 semanas.</div> : (
          <div className="stack" style={{ gap: 4 }}>
            <div className="label">Últimas 2 semanas</div>
            {days.map((x) => (
              <div key={x.day} className="mini"><b>{fmtDate(x.day)}</b>: {[x.bleeding ? 'regla' : '', ...(x.symptoms ?? [])].filter(Boolean).join(', ')}</div>
            ))}
          </div>
        )
      )}
    </section>
  );
}

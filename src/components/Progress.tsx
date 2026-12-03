// Progreso del cliente: mejora de sus PR (1RM estimado con la tabla de la NSCA a partir
// de las series que registra) y sesiones por semana en los últimos 3 meses.
// Lo ven el cliente y el entrenador.
import { useMemo, useState } from 'react';
import type { Exercise, FullProgram, SessionLog, SetLog } from '../lib/types';
import { best1RM, DAY_LETTERS, fmtKg, KEY_LIFTS, repsOf, streakWeeks, weekKey } from '../lib/util';
import { BarChart, LineChart, type Point } from './Charts';

type Props = {
  sets: SetLog[];
  sessions: SessionLog[];
  program: FullProgram | null;
  exercises: Map<string, Exercise>;
  /** Asignación actual: su programa marca el avance y el volumen por sesión */
  assignmentId?: string | null;
  /** Texto en segunda persona (cliente) o tercera (entrenador) */
  you?: boolean;
};

const WEEKS = 13; // ~3 meses

/** Solo los momentos en que mejora la marca: cada punto es un PR nuevo */
function prSeries(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) if (!out.length || p.y > out[out.length - 1].y) out.push(p);
  return out;
}

export default function Progress({ sets, sessions, program, exercises, assignmentId, you = true }: Props) {
  const done = useMemo(() => sessions.filter((s) => s.completed_at), [sessions]);
  const when = useMemo(() => new Map(sessions.map((s) => [s.id, Date.parse(s.completed_at ?? s.started_at)])), [sessions]);
  const okSets = useMemo(() => sets.filter((s) => s.done !== false && when.has(s.session_log_id)), [sets, when]);

  // Ejercicios programados ahora (con alternativas)
  const programmed = useMemo(() => {
    const ids = new Set<string>();
    for (const d of program?.days ?? []) for (const b of d.blocks) for (const it of b.items) { ids.add(it.exercise_id); if (it.alternative_id) ids.add(it.alternative_id); }
    return ids;
  }, [program]);

  /** Evolución del PR de un ejercicio: 1RM estimado (o máximo de repeticiones) por sesión, quedándonos con cada mejora */
  const prOf = (exId: string, kind: '1rm' | 'reps'): Point[] => {
    const by = new Map<string, SetLog[]>();
    for (const s of okSets) if (s.exercise_id === exId) by.set(s.session_log_id, [...(by.get(s.session_log_id) ?? []), s]);
    const pts = [...by].flatMap(([sid, ss]) => {
      const y = kind === 'reps' ? Math.max(0, ...ss.map((s) => repsOf(s.reps))) || null : best1RM(ss);
      return y == null ? [] : [{ t: when.get(sid)!, y }];
    }).sort((a, b) => a.t - b.t);
    return prSeries(pts);
  };

  // Básicos primero; después el resto de ejercicios con kg registrados
  const lifts = useMemo(() => {
    const withData = new Set(okSets.map((s) => s.exercise_id));
    const all = [...exercises.values()];
    const key = KEY_LIFTS.flatMap((k) => all.filter((e) => k.match(e) && (programmed.has(e.id) || withData.has(e.id))).map((e) => ({ e, label: k.label, kind: k.kind })));
    const keyIds = new Set(key.map((x) => x.e.id));
    const withKg = new Set(okSets.filter((s) => s.kg && s.reps).map((s) => s.exercise_id));
    const rest = all.filter((e) => withKg.has(e.id) && !keyIds.has(e.id)).sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .map((e) => ({ e, label: e.name, kind: '1rm' as const }));
    return [...key, ...rest];
  }, [okSets, exercises, programmed]);

  const [sel, setSel] = useState('');
  const cur = lifts.find((x) => x.e.id === sel) ?? lifts.find((x) => prOf(x.e.id, x.kind).length) ?? lifts[0];
  const pts = cur ? prOf(cur.e.id, cur.kind) : [];
  const first = pts[0], last = pts[pts.length - 1];
  const unit = cur?.kind === 'reps' ? 'reps' : 'kg';
  const fmt = (v: number) => (unit === 'reps' ? `${v} reps` : fmtKg(v));

  // Sesiones por semana (últimas 13 semanas)
  const perWeek = program?.days_per_week || program?.days.length || 3;
  const weeks = useMemo(() => {
    const out: { key: string; label: string; v: number; current?: boolean }[] = [];
    const d = new Date();
    for (let i = WEEKS - 1; i >= 0; i--) {
      const x = new Date(d);
      x.setDate(d.getDate() - i * 7);
      const k = weekKey(x);
      const [, m, dd] = k.split('-');
      // Etiqueta cada dos semanas para que no se amontonen
      out.push({ key: k, label: (WEEKS - 1 - i) % 2 === 0 ? `${Number(dd)}/${Number(m)}` : '', v: 0, current: i === 0 });
    }
    const idx = new Map(out.map((w, i) => [w.key, i]));
    for (const s of done) {
      const i = idx.get(weekKey(new Date(s.completed_at!)));
      if (i != null) out[i].v += 1;
    }
    return out;
  }, [done]);
  // Avance del programa actual y series hechas en cada sesión
  const current = useMemo(() => done.filter((s) => assignmentId && s.assignment_id === assignmentId)
    .sort((a, b) => a.completed_at!.localeCompare(b.completed_at!)), [done, assignmentId]);
  const totalSessions = program ? program.weeks * program.days.length : 0;
  const doneSessions = new Set(current.map((s) => `${s.week}|${s.day_id}`)).size;
  const pct = totalSessions ? Math.min(100, Math.round((doneSessions / totalSessions) * 100)) : 0;
  const perSession = useMemo(() => {
    const n = new Map<string, number>();
    for (const x of okSets) n.set(x.session_log_id, (n.get(x.session_log_id) ?? 0) + 1);
    return current.slice(-12).map((s, i, arr) => {
      const d = program?.days.find((x) => x.id === s.day_id);
      return { key: s.id, label: `${s.week}${d ? DAY_LETTERS[d.position - 1] : ''}`, v: n.get(s.id) ?? 0, current: i === arr.length - 1 };
    });
  }, [current, okSets, program]);

  const total3m = weeks.reduce((a, w) => a + w.v, 0);
  const streak = streakWeeks(done.map((s) => s.completed_at!), perWeek);

  return (
    <div className="stack" style={{ gap: 16 }}>
      {program && totalSessions > 0 && (
        <section className="card stack">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <div className="eyebrow">{you ? 'Tu programa' : 'Programa'}</div>
            <div className="mini muted"><b className="num" style={{ color: 'var(--fg)' }}>{doneSessions}</b> de {totalSessions} sesiones</div>
          </div>
          <div style={{ fontWeight: 700 }}>{program.name}</div>
          <div className="bar prog-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Avance del programa">
            <i style={{ width: `${pct}%`, background: 'var(--grad)' }} />
          </div>
          <div className="muted mini">{pct === 100 ? '¡Programa completado!' : `${pct}% completado · ${program.weeks} semanas de ${program.days.length} sesiones`}</div>
        </section>
      )}

      {perSession.length > 0 && (
        <section className="card stack">
          <div className="eyebrow">Volumen por sesión · series hechas</div>
          <BarChart bars={perSession} label="Número de series hechas en cada sesión del programa" />
          <p className="muted mini" style={{ margin: 0 }}>Últimas {perSession.length} sesiones de este programa (semana y día).</p>
        </section>
      )}

      <section className="card stack">
        <div className="eyebrow">{you ? 'Tus PR' : 'PR'} · 1RM estimado</div>
        {lifts.length === 0 ? (
          <div className="muted">{you ? 'Cuando registres series con kilos verás aquí cómo mejoran tus marcas.' : 'Aún no ha registrado series con kilos.'}</div>
        ) : (
          <>
            {lifts.length > 1 && (
              <select className="ex-select" value={cur?.e.id ?? ''} onChange={(e) => setSel(e.target.value)} aria-label="Ejercicio">
                {lifts.map((o) => <option key={o.e.id} value={o.e.id}>{o.label}</option>)}
              </select>
            )}
            {cur && (
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
                <div>
                  {lifts.length === 1 && <div style={{ fontWeight: 700 }}>{cur.label}</div>}
                  {cur.e.name.toLowerCase() !== cur.label.toLowerCase() && <div className="muted mini">{cur.e.name}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="lift-val num">{last ? fmt(last.y) : '—'}</div>
                  <div className="muted mini">{cur.kind === 'reps' ? 'máximo de repeticiones' : 'PR estimado'}</div>
                </div>
              </div>
            )}
            {pts.length > 0 ? (
              <>
                <LineChart points={pts} unit={unit} label={`PR de ${cur!.label}`} />
                {pts.length > 1 ? (
                  <div className="mini up-txt">+{fmt(Math.round((last.y - first.y) * 10) / 10)} desde el {new Date(first.t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })} · {pts.length - 1} {pts.length - 1 === 1 ? 'mejora' : 'mejoras'}</div>
                ) : <div className="muted mini">{you ? 'Tu primera marca. Cada vez que la superes aparecerá un punto nuevo.' : 'Primera marca registrada.'}</div>}
              </>
            ) : <div className="muted mini">{you ? 'Aún no lo has registrado.' : 'Aún no lo ha registrado.'}</div>}
            <p className="muted mini" style={{ margin: 0 }}>
              Cada punto es un PR nuevo. {cur?.kind === 'reps' ? 'Se cuenta la serie con más repeticiones.' : 'El 1RM se estima con la tabla de cargas de la NSCA a partir de la mejor serie de cada sesión (de 1 a 12 repeticiones).'}
            </p>
          </>
        )}
      </section>

      <section className="card stack">
        <div className="eyebrow">Sesiones por semana · últimos 3 meses</div>
        <div className="row" style={{ gap: 16 }}>
          <div><b className="num" style={{ fontSize: 22 }}>{total3m}</b> <span className="muted mini">sesiones</span></div>
          <div><b className="num" style={{ fontSize: 22 }}>{streak}</b> <span className="muted mini">{streak === 1 ? 'semana' : 'semanas'} de racha</span></div>
        </div>
        <BarChart bars={weeks} target={perWeek} label={`Sesiones completadas por semana en las últimas ${WEEKS} semanas. Objetivo: ${perWeek} por semana`} />
        <p className="muted mini" style={{ margin: 0 }}>
          La línea marca {perWeek} {perWeek === 1 ? 'sesión' : 'sesiones'} por semana. La racha cuenta las semanas seguidas con al menos {Math.max(1, Math.ceil((perWeek * 2) / 3))}.
        </p>
      </section>
    </div>
  );
}

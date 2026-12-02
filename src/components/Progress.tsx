// Progreso del cliente: racha, básicos (1RM estimado con la tabla de la NSCA),
// evolución de cargas por ejercicio y volumen semanal. Lo ven el cliente y el entrenador.
import { useMemo, useState } from 'react';
import type { Exercise, FullProgram, OneRepMax, SessionLog, SetLog } from '../lib/types';
import { best1RM, fmtKg, KEY_LIFTS, repsOf, streakWeeks, tonnage, weekKey } from '../lib/util';
import { BarChart, LineChart, type Point } from './Charts';

type Props = {
  sets: SetLog[];
  sessions: SessionLog[];
  program: FullProgram | null;
  exercises: Map<string, Exercise>;
  orm: Map<string, OneRepMax>;
  /** Texto en segunda persona (cliente) o tercera (entrenador) */
  you?: boolean;
};

export default function Progress({ sets, sessions, program, exercises, orm, you = true }: Props) {
  const done = useMemo(() => sessions.filter((s) => s.completed_at), [sessions]);
  const when = useMemo(() => new Map(sessions.map((s) => [s.id, Date.parse(s.completed_at ?? s.started_at)])), [sessions]);
  const okSets = useMemo(() => sets.filter((s) => s.done !== false && when.has(s.session_log_id)), [sets, when]);

  // Ejercicios programados ahora (con alternativas)
  const programmed = useMemo(() => {
    const ids = new Set<string>();
    for (const d of program?.days ?? []) for (const b of d.blocks) for (const it of b.items) { ids.add(it.exercise_id); if (it.alternative_id) ids.add(it.alternative_id); }
    return ids;
  }, [program]);

  /** Serie temporal por sesión de un ejercicio */
  const perSession = (exId: string, f: (s: SetLog[]) => number | null): Point[] => {
    const by = new Map<string, SetLog[]>();
    for (const s of okSets) if (s.exercise_id === exId) by.set(s.session_log_id, [...(by.get(s.session_log_id) ?? []), s]);
    return [...by].flatMap(([sid, ss]) => { const y = f(ss); return y == null ? [] : [{ t: when.get(sid)!, y }]; }).sort((a, b) => a.t - b.t);
  };

  // ── Básicos ──
  const keyLifts = useMemo(() => {
    const withData = new Set(okSets.map((s) => s.exercise_id));
    return KEY_LIFTS.flatMap((k) => {
      const ex = [...exercises.values()].filter((e) => k.match(e) && (programmed.has(e.id) || withData.has(e.id)));
      return ex.map((e) => ({ k, e }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [okSets, exercises, programmed]);

  // ── Ejercicio a elegir ──
  const options = useMemo(() => {
    const withKg = new Set(okSets.filter((s) => s.kg).map((s) => s.exercise_id));
    return [...new Set([...programmed, ...withKg])].filter((id) => withKg.has(id)).map((id) => exercises.get(id)).filter((e): e is Exercise => Boolean(e))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [okSets, programmed, exercises]);
  const [sel, setSel] = useState<string>('');
  const selId = sel || options[0]?.id || '';

  // ── Volumen y racha ──
  const weeks = useMemo(() => {
    const out: { key: string; label: string; v: number; current?: boolean }[] = [];
    const d = new Date();
    for (let i = 7; i >= 0; i--) {
      const x = new Date(d);
      x.setDate(d.getDate() - i * 7);
      const k = weekKey(x);
      const [, m, dd] = k.split('-');
      out.push({ key: k, label: `${Number(dd)}/${Number(m)}`, v: 0, current: i === 0 });
    }
    const idx = new Map(out.map((w, i) => [w.key, i]));
    for (const s of okSets) {
      const i = idx.get(weekKey(new Date(when.get(s.session_log_id)!)));
      if (i != null) out[i].v += tonnage([s]);
    }
    return out;
  }, [okSets, when]);
  const perWeek = program?.days_per_week || program?.days.length || 3;
  const streak = streakWeeks(done.map((s) => s.completed_at!), perWeek);
  const thisWeek = weeks[weeks.length - 1].v;

  const t = you
    ? { streak: 'semanas de racha', sessions: 'sesiones hechas', week: 'kg esta semana', none: 'Cuando completes sesiones verás aquí tu evolución.' }
    : { streak: 'semanas de racha', sessions: 'sesiones hechas', week: 'kg esta semana', none: 'Aún no hay sesiones completadas.' };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="kpis">
        <div className="kpi"><b className="num">{streak}</b><span>{t.streak}</span></div>
        <div className="kpi"><b className="num">{done.length}</b><span>{t.sessions}</span></div>
        <div className="kpi"><b className="num">{thisWeek ? Math.round(thisWeek).toLocaleString('es-ES') : '0'}</b><span>{t.week}</span></div>
      </div>
      <p className="muted mini" style={{ margin: '-6px 0 0' }}>
        La racha cuenta las semanas seguidas con al menos {Math.max(1, Math.ceil((perWeek * 2) / 3))} de {perWeek} sesiones.
      </p>

      {done.length === 0 && <div className="card muted">{t.none}</div>}

      {keyLifts.length > 0 && (
        <section className="stack" style={{ gap: 12 }}>
          <div className="eyebrow">{you ? 'Tus básicos' : 'Básicos'}</div>
          {keyLifts.map(({ k, e }) => {
            const pts = k.kind === 'reps'
              ? perSession(e.id, (ss) => Math.max(0, ...ss.map((s) => repsOf(s.reps))) || null)
              : perSession(e.id, (ss) => best1RM(ss));
            const cur = k.kind === '1rm' ? orm.get(e.id) : undefined;
            const now = k.kind === '1rm' ? (cur?.kg ?? pts[pts.length - 1]?.y ?? null) : pts[pts.length - 1]?.y ?? null;
            const first = pts[0];
            const lastPt = pts[pts.length - 1];
            const delta = first && lastPt ? lastPt.y - first.y : 0;
            return (
              <article key={e.id} className="card stack lift">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{k.label}</div>
                    {e.name.toLowerCase() !== k.label.toLowerCase() && <div className="muted mini">{e.name}</div>}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="lift-val num">{now != null ? (k.kind === 'reps' ? `${now} reps` : fmtKg(now)) : '—'}</div>
                    <div className="muted mini">{k.kind === 'reps' ? 'máximo' : cur?.source === 'estimated' || !cur ? '1RM estimado' : '1RM'}</div>
                    {k.kind === '1rm' && cur && lastPt && lastPt.y !== cur.kg && <div className="muted mini">última sesión: {fmtKg(lastPt.y)}</div>}
                  </div>
                </div>
                {pts.length > 0 ? (
                  <>
                    <LineChart points={pts} unit={k.kind === 'reps' ? 'reps' : 'kg'} label={k.label} />
                    {pts.length > 1 && delta !== 0 && (
                      <div className={`mini ${delta > 0 ? 'up-txt' : 'muted'}`}>
                        {delta > 0 ? '+' : ''}{k.kind === 'reps' ? `${delta} reps` : fmtKg(delta)} desde el {new Date(first.t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}
                      </div>
                    )}
                  </>
                ) : <div className="muted mini">{you ? 'Aún no lo has registrado.' : 'Aún no lo ha registrado.'} {k.kind === '1rm' ? 'El 1RM se estima con la mejor serie de cada sesión (tabla de la NSCA).' : ''}</div>}
              </article>
            );
          })}
          <p className="muted mini" style={{ margin: 0 }}>1RM estimado con la tabla de cargas de la NSCA a partir de la mejor serie de cada sesión (de 1 a 12 repeticiones).</p>
        </section>
      )}

      {options.length > 0 && (
        <section className="card stack">
          <div className="eyebrow">Evolución por ejercicio</div>
          <select className="ex-select" value={selId} onChange={(e) => setSel(e.target.value)} aria-label="Ejercicio">
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {(() => {
            const pts = perSession(selId, (ss) => Math.max(0, ...ss.map((s) => s.kg ?? 0)) || null);
            const mine = okSets.filter((s) => s.exercise_id === selId && s.kg);
            const top = mine.reduce<SetLog | null>((b, s) => (!b || s.kg! > b.kg! || (s.kg === b.kg && repsOf(s.reps) > repsOf(b.reps)) ? s : b), null);
            const e1 = best1RM(mine);
            return (
              <>
                <LineChart points={pts} unit="kg" label={`Carga máxima de ${exercises.get(selId)?.name ?? ''}`} />
                <div className="muted mini">
                  Carga máxima de cada sesión.{top ? ` Mejor serie: ${fmtKg(top.kg!)} × ${top.reps ?? '?'}` : ''}{e1 ? ` · 1RM estimado ${fmtKg(e1)}` : ''}
                </div>
              </>
            );
          })()}
        </section>
      )}

      {done.length > 0 && (
        <section className="card stack">
          <div className="eyebrow">Volumen semanal (kg movidos)</div>
          <BarChart bars={weeks} label="Kg movidos por semana en las últimas 8 semanas" />
        </section>
      )}
    </div>
  );
}

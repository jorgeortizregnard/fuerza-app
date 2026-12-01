import { Link } from 'react-router-dom';
import { useClient } from './ClientApp';
import { listSetLogs } from '../../lib/api';
import { DAY_LETTERS, dayTitle, FEELINGS, fmtDate } from '../../lib/util';
import { ErrorBox, Loading, useLoad } from '../../components/ui';

export default function History() {
  const { data } = useClient();
  const { program: p, logs, exercises } = data;
  const completed = logs.filter((l) => l.completed_at).sort((a, b) => b.completed_at!.localeCompare(a.completed_at!));
  const sets = useLoad(() => listSetLogs(completed.map((l) => l.id)), [completed.length]);

  if (!p) return (<><header className="topbar"><h1>Historial</h1></header><main><div className="card muted">Aún no hay sesiones.</div></main></>);
  if (sets.loading && !sets.data) return <Loading />;

  // Mejor carga por ejercicio (kg máximo)
  const best = new Map<string, number>();
  for (const s of sets.data ?? []) if (s.kg != null && s.done) best.set(s.exercise_id, Math.max(best.get(s.exercise_id) ?? 0, s.kg));
  const tonnage = (id: string) => (sets.data ?? []).filter((s) => s.session_log_id === id && s.kg).reduce((t, s) => t + (s.kg ?? 0) * (parseInt(s.reps ?? '0') || 0), 0);

  return (
    <>
      <header className="topbar"><h1>Historial</h1></header>
      <main>
        <ErrorBox error={sets.error} />
        {best.size > 0 && (
          <section className="card">
            <div className="eyebrow" style={{ marginBottom: 6 }}>Tus mejores cargas</div>
            {[...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, kg]) => (
              <div className="pr" key={id}>
                <div className="medal">★</div>
                <div>{exercises.get(id)?.name ?? id}</div>
                <div className="w num">{kg} kg</div>
              </div>
            ))}
          </section>
        )}
        <section className="card">
          <div className="eyebrow" style={{ marginBottom: 6 }}>Sesiones completadas</div>
          {completed.length === 0 && <p className="muted">Cuando termines tu primera sesión aparecerá aquí.</p>}
          {completed.map((l) => {
            const d = p.days.find((x) => x.id === l.day_id);
            const t = tonnage(l.id);
            return (
              <Link key={l.id} to={`/app/sesion/${l.week}/${l.day_id}`} className="simple-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                <div className="session" style={{ cursor: 'pointer' }}>
                  <div className="letter" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}>{d ? DAY_LETTERS[d.position - 1] : '·'}</div>
                </div>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>Semana {l.week} · {d ? dayTitle(d.name) : ''}</div>
                  <div className="muted mini">
                    {fmtDate(l.completed_at)}{l.session_rpe ? ` · RPE ${l.session_rpe}` : ''}{l.feeling ? ` · ${FEELINGS[l.feeling - 1]}` : ''}{t ? ` · ${Math.round(t).toLocaleString('es-ES')} kg movidos` : ''}
                  </div>
                  {l.coach_reply && <div className="reply mini" style={{ marginTop: 6 }}><b>Entrenador:</b> {l.coach_reply}</div>}
                </div>
              </Link>
            );
          })}
        </section>
      </main>
    </>
  );
}

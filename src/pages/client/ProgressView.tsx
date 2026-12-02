import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useClient } from './ClientApp';
import { listClientSessions, listClientSetLogs } from '../../lib/api';
import { isOffline, readLocal, writeLocal } from '../../lib/outbox';
import type { SessionLog, SetLog } from '../../lib/types';
import { DAY_LETTERS, dayTitle, FEELINGS, fmtDate, tonnage } from '../../lib/util';
import { ErrorBox, Loading, useLoad } from '../../components/ui';
import Progress from '../../components/Progress';

type Hist = { prev: SetLog[]; prevSessions: SessionLog[] };

export default function ProgressView() {
  const { profile } = useAuth();
  const { data } = useClient();
  const { program: p, exercises, orm, logs } = data;

  // Todo su historial (también de programas anteriores). Sin conexión, lo último guardado.
  const hist = useLoad(async () => {
    const key = `fuerza:hist:${profile!.id}`;
    try {
      if (isOffline()) throw new Error('offline');
      const [prevSessions, prev] = await Promise.all([listClientSessions(profile!.id, 500), listClientSetLogs(profile!.id)]);
      writeLocal(key, { prev, prevSessions } satisfies Hist);
      return { prev, prevSessions };
    } catch (e) {
      const h = readLocal<Hist | null>(key, null);
      if (!h) throw e;
      return h;
    }
  }, [profile?.id, logs.length]);

  if (hist.loading && !hist.data) return <Loading />;
  const sessions = [...(hist.data?.prevSessions ?? []), ...logs.filter((l) => !hist.data?.prevSessions.some((x) => x.id === l.id))];
  const sets = hist.data?.prev ?? [];
  const completed = logs.filter((l) => l.completed_at).sort((a, b) => b.completed_at!.localeCompare(a.completed_at!));

  return (
    <>
      <header className="topbar"><h1>Progreso</h1></header>
      <main>
        <ErrorBox error={hist.error} />
        <Progress sets={sets} sessions={sessions} program={p} exercises={exercises} orm={orm} />
        {p && completed.length > 0 && (
          <section className="card">
            <div className="eyebrow" style={{ marginBottom: 6 }}>Sesiones de este programa</div>
            {completed.map((l) => {
              const d = p.days.find((x) => x.id === l.day_id);
              const t = tonnage(sets.filter((s) => s.session_log_id === l.id));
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
        )}
      </main>
    </>
  );
}

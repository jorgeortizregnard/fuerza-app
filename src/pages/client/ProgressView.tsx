import { useAuth } from '../../lib/auth';
import { useClient } from './ClientApp';
import { listClientSessions, listClientSetLogs } from '../../lib/api';
import { isOffline, readLocal, writeLocal } from '../../lib/outbox';
import type { SessionLog, SetLog } from '../../lib/types';
import { ErrorBox, Loading, useLoad } from '../../components/ui';
import Progress from '../../components/Progress';

type Hist = { prev: SetLog[]; prevSessions: SessionLog[] };

export default function ProgressView() {
  const { profile } = useAuth();
  const { data } = useClient();
  const { program: p, exercises, logs } = data;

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

  return (
    <>
      <header className="topbar"><h1>Progreso</h1></header>
      <main>
        <ErrorBox error={hist.error} />
        <Progress sets={sets} sessions={sessions} program={p} exercises={exercises} assignmentId={data.assignment?.id} />
      </main>
    </>
  );
}

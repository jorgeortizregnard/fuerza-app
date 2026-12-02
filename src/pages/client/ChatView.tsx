import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useClient } from './ClientApp';
import Chat from '../../components/Chat';
import type { Exercise } from '../../lib/types';

export default function ChatView() {
  const { profile } = useAuth();
  const { data, refreshUnread } = useClient();
  const [params] = useSearchParams();
  const initial = params.get('ejercicio');

  // Ejercicios de su programa (y sus alternativas) para etiquetar los vídeos
  const options = useMemo(() => {
    const ids = new Set<string>();
    for (const d of data.program?.days ?? [])
      for (const b of d.blocks) for (const it of b.items) { ids.add(it.exercise_id); if (it.alternative_id) ids.add(it.alternative_id); }
    if (initial) ids.add(initial);
    return [...ids].map((id) => data.exercises.get(id)).filter((e): e is Exercise => Boolean(e)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [data.program, data.exercises, initial]);

  return (
    <>
      <header className="topbar"><h1>Tu entrenador</h1></header>
      <main className="chat-main">
        {initial && (
          <div className="alert info">
            Graba 2 o 3 repeticiones de <b>{data.exercises.get(initial)?.name ?? 'tu ejercicio'}</b> de lado o en diagonal, con el cuerpo entero en el plano. Pulsa la cámara para grabarlo o elegirlo de tu galería.
          </div>
        )}
        <Chat
          clientId={profile!.id} me={profile!.id} otherName="tu entrenador"
          exercises={data.exercises} exerciseOptions={options} initialExercise={initial}
          onRead={refreshUnread}
        />
      </main>
    </>
  );
}

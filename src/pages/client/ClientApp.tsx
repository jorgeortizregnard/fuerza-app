import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { unreadMessages, getActiveAssignment, getExercises, getOneRepMaxes, getProgram, listSessionLogs } from '../../lib/api';
import { isOffline, pendingOrms, readLocal, startOutbox, useOutbox, withPending, writeLocal } from '../../lib/outbox';
import type { Assignment, Exercise, FullProgram, OneRepMax, SessionLog } from '../../lib/types';
import { ErrorBox, Icon, Loading, useLoad } from '../../components/ui';
import Today from './Today';
import ProgramView from './ProgramView';
import SessionView from './SessionView';
import ProgressView from './ProgressView';
import ProfileView from './ProfileView';
import ChatView from './ChatView';

export interface ClientData {
  assignment: Assignment | null;
  program: FullProgram | null;
  logs: SessionLog[];
  exercises: Map<string, Exercise>;
  orm: Map<string, OneRepMax>;
}

type Snapshot = { assignment: Assignment | null; program: FullProgram | null; logs: SessionLog[]; exercises: Exercise[]; orm: OneRepMax[] };

/** Aviso discreto cuando no hay cobertura o quedan cambios por enviar. */
function SyncBar() {
  const { pending, online } = useOutbox();
  if (online && !pending) return null;
  return (
    <div className="syncbar" role="status">
      {!online
        ? pending ? `Sin conexión · ${pending} ${pending === 1 ? 'cambio guardado' : 'cambios guardados'} en el móvil` : 'Sin conexión · lo que apuntes se guarda en el móvil'
        : `Enviando ${pending} ${pending === 1 ? 'cambio' : 'cambios'}…`}
    </div>
  );
}

const Ctx = createContext<{ data: ClientData; reload: () => void; unread: number; refreshUnread: () => void }>(null as never);
export const useClient = () => useContext(Ctx);

export default function ClientApp() {
  const { profile } = useAuth();
  useEffect(startOutbox, []);
  // Mensajes del entrenador sin leer (se revisa cada minuto y al volver a la app)
  const [unread, setUnread] = useState(0);
  const refreshUnread = useCallback(() => {
    if (!profile || isOffline()) return;
    unreadMessages(profile.id, profile.id).then(setUnread).catch(() => {});
  }, [profile]);
  useEffect(() => {
    refreshUnread();
    const id = setInterval(refreshUnread, 60_000);
    const vis = () => document.visibilityState === 'visible' && refreshUnread();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [refreshUnread]);
  const { data, error, loading, reload } = useLoad<ClientData>(async () => {
    const key = `fuerza:snap:${profile!.id}`;
    let snap: Snapshot;
    try {
      if (isOffline()) throw new Error('Sin conexión y sin datos guardados en este móvil.');
      const [assignment, exercises, orm] = await Promise.all([
        getActiveAssignment(profile!.id), getExercises(), getOneRepMaxes(profile!.id)
      ]);
      const program = assignment ? await getProgram(assignment.program_id) : null;
      const logs = assignment ? await listSessionLogs(assignment.id) : [];
      snap = { assignment, program, logs, exercises: [...exercises.values()], orm: [...orm.values()] };
      writeLocal(key, snap);
    } catch (e) {
      // Sin conexión: abrimos con lo último que se descargó en este móvil
      const cached = readLocal<Snapshot | null>(key, null);
      if (!cached) throw e;
      snap = cached;
    }
    return {
      assignment: snap.assignment,
      program: snap.program,
      logs: snap.assignment ? withPending(snap.logs, snap.assignment.id) : snap.logs,
      exercises: new Map(snap.exercises.map((x) => [x.id, x])),
      orm: new Map([...snap.orm, ...pendingOrms(profile!.id)].map((x) => [x.exercise_id, x]))
    };
  }, [profile?.id]);

  return (
    <div className="app">
      <SyncBar />
      {loading && !data ? <Loading /> : error ? <main><ErrorBox error={error} /></main> : (
        <Ctx.Provider value={{ data: data!, reload, unread, refreshUnread }}>
          <Routes>
            <Route index element={<Today />} />
            <Route path="programa" element={<ProgramView />} />
            <Route path="sesion/:week/:dayId" element={<SessionView />} />
            <Route path="progreso" element={<ProgressView />} />
            <Route path="historial" element={<Navigate to="/app/progreso" replace />} />
            <Route path="perfil" element={<ProfileView />} />
            <Route path="chat" element={<ChatView />} />
          </Routes>
        </Ctx.Provider>
      )}
      <nav className="tabs" aria-label="Secciones">
        <div className="in">
          <NavLink end to="/app" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.home}Hoy</NavLink>
          <NavLink to="/app/programa" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.cal}Programa</NavLink>
          <NavLink to="/app/chat" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>
            {Icon.chat}Entrenador{unread > 0 && <span className="tab-badge num" aria-label={`${unread} sin leer`}>{unread}</span>}
          </NavLink>
          <NavLink to="/app/progreso" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.chart}Progreso</NavLink>
          <NavLink to="/app/perfil" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.user}Perfil</NavLink>
        </div>
      </nav>
    </div>
  );
}

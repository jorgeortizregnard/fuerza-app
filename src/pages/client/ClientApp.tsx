import { createContext, useContext } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { getActiveAssignment, getExercises, getOneRepMaxes, getProgram, listSessionLogs } from '../../lib/api';
import type { Assignment, Exercise, FullProgram, OneRepMax, SessionLog } from '../../lib/types';
import { ErrorBox, Icon, Loading, useLoad } from '../../components/ui';
import Today from './Today';
import ProgramView from './ProgramView';
import SessionView from './SessionView';
import History from './History';
import ProfileView from './ProfileView';

export interface ClientData {
  assignment: Assignment | null;
  program: FullProgram | null;
  logs: SessionLog[];
  exercises: Map<string, Exercise>;
  orm: Map<string, OneRepMax>;
}

const Ctx = createContext<{ data: ClientData; reload: () => void }>(null as never);
export const useClient = () => useContext(Ctx);

export default function ClientApp() {
  const { profile } = useAuth();
  const { data, error, loading, reload } = useLoad<ClientData>(async () => {
    const [assignment, exercises, orm] = await Promise.all([
      getActiveAssignment(profile!.id), getExercises(), getOneRepMaxes(profile!.id)
    ]);
    const program = assignment ? await getProgram(assignment.program_id) : null;
    const logs = assignment ? await listSessionLogs(assignment.id) : [];
    return { assignment, program, logs, exercises, orm };
  }, [profile?.id]);

  return (
    <div className="app">
      {loading && !data ? <Loading /> : error ? <main><ErrorBox error={error} /></main> : (
        <Ctx.Provider value={{ data: data!, reload }}>
          <Routes>
            <Route index element={<Today />} />
            <Route path="programa" element={<ProgramView />} />
            <Route path="sesion/:week/:dayId" element={<SessionView />} />
            <Route path="historial" element={<History />} />
            <Route path="perfil" element={<ProfileView />} />
          </Routes>
        </Ctx.Provider>
      )}
      <nav className="tabs" aria-label="Secciones">
        <div className="in">
          <NavLink end to="/app" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.home}Hoy</NavLink>
          <NavLink to="/app/programa" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.cal}Programa</NavLink>
          <NavLink to="/app/historial" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.chart}Historial</NavLink>
          <NavLink to="/app/perfil" className="tab" style={({ isActive }) => ({ color: isActive ? 'var(--accent)' : undefined })}>{Icon.user}Perfil</NavLink>
        </div>
      </nav>
    </div>
  );
}

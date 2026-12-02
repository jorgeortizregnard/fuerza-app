import { NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { Logo } from '../../components/ui';
import Clients from './Clients';
import ClientDetail from './ClientDetail';
import Library from './Library';
import ProgramEditor from './ProgramEditor';

export default function CoachApp() {
  const { profile, signOut } = useAuth();
  return (
    <div className="coach">
      <header className="coach-top">
        <div style={{ flex: 1 }}><Logo size={22} /></div>
        <nav className="coach-nav">
          <NavLink end to="/panel" className={({ isActive }) => (isActive ? 'active' : '')}>Clientes</NavLink>
          <NavLink to="/panel/biblioteca" className={({ isActive }) => (isActive ? 'active' : '')}>Programas y ejercicios</NavLink>
        </nav>
        <span className="muted mini">{profile?.full_name || profile?.email}</span>
        <button className="btn btn-ghost" style={{ padding: '8px 14px' }} onClick={signOut}>Salir</button>
      </header>
      <Routes>
        <Route index element={<Clients />} />
        <Route path="cliente/:id" element={<ClientDetail />} />
        <Route path="biblioteca" element={<Library />} />
        <Route path="programas/:id" element={<ProgramEditor />} />
      </Routes>
    </div>
  );
}

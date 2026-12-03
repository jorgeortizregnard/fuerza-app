import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { disablePush } from '../../lib/push';
import { listClients, listInbox } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Logo } from '../../components/ui';
import Clients from './Clients';
import ClientDetail from './ClientDetail';
import Library from './Library';
import ProgramEditor from './ProgramEditor';
import Inbox from './Inbox';

export default function CoachApp() {
  const { profile, signOut } = useAuth();
  // Mensajes de clientes sin leer, para el aviso en el menú
  const [unread, setUnread] = useState(0);
  const refresh = useCallback(async () => {
    if (!profile) return;
    try {
      const clients = await listClients(profile.id);
      const msgs = await listInbox(clients.map((c) => c.id));
      setUnread(msgs.filter((m) => m.sender_id !== profile.id && !m.read_at).length);
    } catch { /* se reintenta */ }
  }, [profile]);
  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 60_000);
    return () => clearInterval(id);
  }, [refresh]);
  return (
    <div className="coach">
      <header className="coach-top">
        <div style={{ flex: 1 }}><Logo size={22} /></div>
        <nav className="coach-nav">
          <NavLink end to="/panel" className={({ isActive }) => (isActive ? 'active' : '')}>Clientes</NavLink>
          <NavLink to="/panel/mensajes" className={({ isActive }) => (isActive ? 'active' : '')}>
            Mensajes{unread > 0 && <span className="nav-badge num">{unread}</span>}
          </NavLink>
          <NavLink to="/panel/biblioteca" className={({ isActive }) => (isActive ? 'active' : '')}>Programas y ejercicios</NavLink>
        </nav>
        <span className="muted mini">{profile?.full_name || profile?.email}</span>
        <button className="btn btn-ghost" style={{ padding: '8px 14px' }} onClick={async () => { await disablePush().catch(() => {}); signOut(); }}>Salir</button>
      </header>
      <Routes>
        <Route index element={<Clients />} />
        <Route path="cliente/:id" element={<ClientDetail />} />
        <Route path="biblioteca" element={<Library />} />
        <Route path="mensajes" element={<Inbox />} />
        <Route path="mensajes/:id" element={<Inbox onRead={refresh} />} />
        <Route path="programas/:id" element={<ProgramEditor />} />
      </Routes>
    </div>
  );
}

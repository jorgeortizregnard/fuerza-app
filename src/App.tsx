import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { configured } from './lib/supabase';
import { Loading, Logo } from './components/ui';
import Login from './pages/Login';
import Onboarding from './pages/client/Onboarding';
import ClientApp from './pages/client/ClientApp';
import CoachApp from './pages/coach/CoachApp';

function Gate() {
  const { session, profile, loading } = useAuth();
  if (!configured)
    return (
      <div className="auth">
        <Logo />
        <div className="alert">Falta configurar Supabase: añade VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver README).</div>
      </div>
    );
  if (loading) return <Loading />;
  if (!session)
    return (
      <Routes>
        <Route path="/registro" element={<Login mode="signup" />} />
        <Route path="*" element={<Login mode="login" />} />
      </Routes>
    );
  if (!profile) return <Loading text="Preparando tu cuenta…" />;
  if (profile.role === 'coach')
    return (
      <Routes>
        <Route path="/panel/*" element={<CoachApp />} />
        <Route path="*" element={<Navigate to="/panel" replace />} />
      </Routes>
    );
  if (!profile.onboarded) return <Onboarding />;
  return (
    <Routes>
      <Route path="/app/*" element={<ClientApp />} />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}

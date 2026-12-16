import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { ErrorBox, Logo } from '../components/ui';

export default function Login({ mode }: { mode: 'login' | 'signup' }) {
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState(params.get('codigo') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [info, setInfo] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo('');
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name, invite_code: code.trim().toUpperCase() }, emailRedirectTo: window.location.origin }
        });
        if (error) throw error;
        if (!data.session) setInfo('Te hemos enviado un correo para confirmar tu cuenta. Ábrelo y vuelve a entrar.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (error.message === 'Invalid login credentials') throw new Error('Correo o contraseña incorrectos.');
          if (error.status === 0 || (error.status ?? 0) >= 500 || /fetch|network/i.test(error.message))
            throw new Error('El servidor de FUERZA no responde ahora mismo. Tus datos están bien: inténtalo de nuevo en unos minutos.');
          throw new Error(error.message);
        }
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!email) return setError(new Error('Escribe tu correo y vuelve a pulsar.'));
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) setError(error);
    else setInfo('Te hemos enviado un enlace para cambiar la contraseña.');
  }

  return (
    <div className="auth">
      <Logo />
      <div>
        <h1 className="h2" style={{ fontSize: 26 }}>{mode === 'signup' ? 'Crea tu cuenta' : 'Entra a tu entrenamiento'}</h1>
        <p className="muted" style={{ margin: '6px 0 0' }}>
          {mode === 'signup' ? 'Tu entrenador te ha invitado a FUERZA.' : 'Tu programa, tus cargas y tu progreso, en un sitio.'}
        </p>
      </div>
      <form className="card stack" onSubmit={submit}>
        {mode === 'signup' && (
          <div className="field">
            <label htmlFor="n">Nombre</label>
            <input id="n" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
          </div>
        )}
        <div className="field">
          <label htmlFor="e">Correo</label>
          <input id="e" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="p">Contraseña</label>
          <input id="p" type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        </div>
        {mode === 'signup' && (
          <div className="field">
            <label htmlFor="c">Código de tu entrenador</label>
            <input id="c" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ej. 7F3K2A" style={{ textTransform: 'uppercase' }} />
          </div>
        )}
        <ErrorBox error={error} />
        {info && <div className="alert info">{info}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Un momento…' : mode === 'signup' ? 'Crear cuenta' : 'Entrar'}
        </button>
        {mode === 'login' && (
          <button type="button" className="linkbtn" onClick={reset}>He olvidado mi contraseña</button>
        )}
      </form>
      <p className="muted" style={{ textAlign: 'center', margin: 0 }}>
        {mode === 'signup' ? <>¿Ya tienes cuenta? <Link to="/">Entra</Link></> : <>¿Primera vez? <Link to="/registro">Crea tu cuenta</Link></>}
      </p>
    </div>
  );
}

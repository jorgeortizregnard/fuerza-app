import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { getIntake } from '../../lib/api';
import { age, GOALS, WEEKDAYS } from '../../lib/util';
import { ErrorBox, useLoad } from '../../components/ui';

export default function ProfileView() {
  const { profile, signOut } = useAuth();
  const intake = useLoad(() => getIntake(profile!.id), [profile?.id]);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const i = intake.data;

  return (
    <>
      <header className="topbar"><h1>Perfil</h1></header>
      <main>
        <section className="card stack">
          <div className="h2">{profile?.full_name}</div>
          <div className="muted">{profile?.email}</div>
          {i && (
            <dl className="sum">
              <dt>Edad</dt><dd>{age(i.birth_date) ?? '—'} años</dd>
              <dt>Altura · peso</dt><dd>{i.height_cm} cm · {i.weight_kg} kg</dd>
              <dt>Días</dt><dd>{WEEKDAYS.filter((d) => i.available_days.includes(d.id)).map((d) => d.short).join(' · ')}</dd>
              <dt>Objetivos</dt><dd>{GOALS.filter((g) => i.goals.includes(g.id)).map((g) => g.label).join(', ')}{i.goals_other ? ` (${i.goals_other})` : ''}</dd>
            </dl>
          )}
        </section>
        <section className="card stack">
          <div className="field">
            <label htmlFor="pw">Cambiar contraseña</label>
            <input id="pw" type="password" minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
          </div>
          <button className="btn btn-ghost" disabled={pw.length < 6} onClick={async () => {
            const { error } = await supabase.auth.updateUser({ password: pw });
            if (error) setErr(error); else { setMsg('Contraseña actualizada.'); setPw(''); }
          }}>Guardar contraseña</button>
          {msg && <div className="alert info">{msg}</div>}
          <ErrorBox error={err ?? intake.error} />
        </section>
        <button className="btn btn-danger" onClick={signOut}>Cerrar sesión</button>
      </main>
    </>
  );
}

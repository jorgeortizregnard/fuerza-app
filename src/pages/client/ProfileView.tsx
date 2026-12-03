import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { getIntake, updateIntake } from '../../lib/api';
import { isOffline } from '../../lib/outbox';
import type { Intake } from '../../lib/types';
import { age, fmtDate, fmtKg, GOALS, WEEKDAYS } from '../../lib/util';
import { ErrorBox, Toggle, useLoad } from '../../components/ui';
import { useClient } from './ClientApp';
import PushCard from '../../components/PushCard';
import { disablePush } from '../../lib/push';
import { CycleForm, cycleFormError, cycleFormFrom, cycleFormToRow, type CycleFormValue } from '../../components/Cycle';
import { useCycle } from '../../lib/cycle';

export default function ProfileView() {
  const { profile, signOut } = useAuth();
  const intake = useLoad(() => getIntake(profile!.id), [profile?.id]);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [editing, setEditing] = useState(false);
  const i = intake.data;

  return (
    <>
      <header className="topbar"><h1>Perfil</h1></header>
      <main>
        <section className="card stack">
          <div className="h2">{profile?.full_name}</div>
          <div className="muted">{profile?.email}</div>
          {i && !editing && (
            <>
              <dl className="sum">
                <dt>Edad</dt><dd>{age(i.birth_date) ?? '—'} años</dd>
                <dt>Altura · peso</dt><dd>{i.height_cm} cm · {i.weight_kg} kg</dd>
                <dt>Días</dt><dd>{WEEKDAYS.filter((d) => i.available_days.includes(d.id)).map((d) => d.short).join(' · ')}</dd>
                <dt>Objetivos</dt><dd>{GOALS.filter((g) => i.goals.includes(g.id)).map((g) => g.label).join(', ')}{i.goals_other ? ` (${i.goals_other})` : ''}</dd>
              </dl>
              <button className="btn btn-ghost" onClick={() => setEditing(true)}>Cambiar peso, días u objetivos</button>
            </>
          )}
          {i && editing && <IntakeForm intake={i} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); intake.reload(); }} />}
        </section>
        {profile && <PushCard userId={profile.id} />}
        <OrmSection />
        {i?.sex === 'mujer' && <CycleSection clientId={profile!.id} />}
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
        <button className="btn btn-danger" onClick={async () => { await disablePush().catch(() => {}); signOut(); }}>Cerrar sesión</button>
      </main>
    </>
  );
}

/** Ajustes del ciclo: compartirlo o no, menopausia o posmenopausia, y las fechas */
function CycleSection({ clientId }: { clientId: string }) {
  const cycle = useCycle(clientId);
  const saved = cycle.data?.settings ?? null;
  const [v, setV] = useState<CycleFormValue | null>(null);
  const [ok, setOk] = useState(false);
  const value = v ?? cycleFormFrom(saved);
  const err = v ? cycleFormError(v) : null;
  return (
    <section className="card stack">
      <div className="eyebrow">Ciclo menstrual</div>
      <p className="muted mini" style={{ margin: 0 }}>Nos ayuda a adaptar tu entrenamiento. Puedes cambiarlo o dejar de compartirlo cuando quieras.</p>
      <CycleForm value={value} onChange={(x) => { setV(x); setOk(false); }} />
      {v && err && <div className="muted mini">{err}</div>}
      {v && (
        <button className="btn btn-primary" disabled={Boolean(err)} onClick={() => { cycle.saveSettings(cycleFormToRow(v)); setV(null); setOk(true); }}>
          Guardar
        </button>
      )}
      {ok && <div className="alert info">Guardado.</div>}
    </section>
  );
}

/** Editar peso, días disponibles y objetivos */
function IntakeForm({ intake, onCancel, onSaved }: { intake: Intake; onCancel: () => void; onSaved: () => void }) {
  const [weight, setWeight] = useState(intake.weight_kg != null ? String(intake.weight_kg).replace('.', ',') : '');
  const [days, setDays] = useState<string[]>(intake.available_days);
  const [goals, setGoals] = useState<string[]>(intake.goals);
  const [other, setOther] = useState(intake.goals_other ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const flip = (xs: string[], v: string) => (xs.includes(v) ? xs.filter((x) => x !== v) : [...xs, v]);
  const kg = Number(weight.replace(',', '.'));
  const problem = !weight || !(kg >= 30 && kg <= 250) ? 'Indica tu peso en kg.'
    : !days.length ? 'Elige al menos un día.'
    : !goals.length ? 'Elige al menos un objetivo.'
    : goals.includes('otros') && !other.trim() ? 'Cuéntanos tu otro objetivo.' : null;

  async function save() {
    if (problem || busy) return;
    if (isOffline()) return setErr(new Error('Necesitas conexión para guardar los cambios.'));
    setBusy(true);
    setErr(null);
    try {
      await updateIntake(intake.client_id, {
        weight_kg: Math.round(kg * 10) / 10,
        available_days: WEEKDAYS.map((d) => d.id).filter((d) => days.includes(d)),
        goals, goals_other: goals.includes('otros') ? other.trim() : null
      }, intake.weight_kg);
      onSaved();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="field"><label htmlFor="kg">Peso (kg)</label><input id="kg" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></div>
      <div>
        <div className="label" style={{ marginBottom: 6 }}>Días que puedes entrenar</div>
        <div className="daypick">{WEEKDAYS.map((d) => <Toggle key={d.id} on={days.includes(d.id)} onClick={() => setDays(flip(days, d.id))}>{d.short}</Toggle>)}</div>
      </div>
      <div>
        <div className="label" style={{ marginBottom: 6 }}>Objetivos</div>
        <div className="opts col">{GOALS.map((g) => <Toggle key={g.id} on={goals.includes(g.id)} onClick={() => setGoals(flip(goals, g.id))}>{g.label}</Toggle>)}</div>
      </div>
      {goals.includes('otros') && <div className="field"><label>Cuéntanos tu otro objetivo</label><textarea value={other} onChange={(e) => setOther(e.target.value)} /></div>}
      {problem && <div className="muted mini">{problem}</div>}
      <ErrorBox error={err} />
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-primary" style={{ flex: 1 }} disabled={Boolean(problem) || busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button className="btn btn-ghost" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
      <div className="muted mini">Tu entrenador verá los cambios en tu ficha.</div>
    </div>
  );
}

/** Sus 1RM actuales (los pone el entrenador o se estiman al entrenar) */
function OrmSection() {
  const { data } = useClient();
  const rows = [...data.orm.values()]
    .map((o) => ({ o, name: data.exercises.get(o.exercise_id)?.name ?? o.exercise_id }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return (
    <section className="card stack">
      <div className="eyebrow">Tus 1RM</div>
      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Aún no hay ninguno. Tu entrenador los indicará o se calcularán con tus mejores series al entrenar.</p>
      ) : (
        <>
          <dl className="sum">
            {rows.map(({ o, name }) => (
              <div key={o.exercise_id} style={{ display: 'contents' }}>
                <dt>{name}</dt>
                <dd><b className="num">{fmtKg(Number(o.kg))}</b> <span className="muted mini">{o.source === 'estimated' ? 'estimado' : 'test'} · {fmtDate(o.tested_on)}</span></dd>
              </div>
            ))}
          </dl>
          <p className="muted mini" style={{ margin: 0 }}>Con ellos se calculan tus kilos en cada serie. Suben solos cuando superas tu marca (tabla de la NSCA).</p>
        </>
      )}
    </section>
  );
}

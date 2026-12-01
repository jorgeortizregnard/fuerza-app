import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { saveIntake } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import type { Intake } from '../../lib/types';
import { GOALS, PARQ, WEEKDAYS } from '../../lib/util';
import { ErrorBox, Logo, Toggle } from '../../components/ui';

type YN = boolean | null;

export default function Onboarding() {
  const { profile, refresh, signOut } = useAuth();
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const parts = (profile?.full_name ?? '').trim().split(/\s+/);
  const [f, setF] = useState({
    first: parts[0] ?? '', last: parts.slice(1).join(' '), birth: '', sex: '' as '' | 'mujer' | 'hombre' | 'otro',
    height: '', weight: '', parq: Array<YN>(7).fill(null), years: '', weights: null as YN,
    days: [] as string[], goals: [] as string[], other: '',
    cycle: null as YN, lastPeriod: '', cycleLen: '28', periodLen: '5', contraception: null as YN
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const toggleIn = (k: 'days' | 'goals', v: string) => set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);

  const steps = ['datos', 'parq', 'experiencia', 'objetivos', ...(f.sex === 'mujer' ? ['ciclo'] : []), 'resumen'];
  const cur = steps[step];

  function validate(): string | null {
    if (cur === 'datos') {
      if (!f.first.trim() || !f.last.trim()) return 'Escribe tu nombre y apellidos.';
      if (!f.birth) return 'Indica tu fecha de nacimiento.';
      if (!f.sex) return 'Indica tu sexo.';
      if (!f.height || !f.weight) return 'Indica tu altura y tu peso.';
    }
    if (cur === 'parq' && f.parq.includes(null)) return 'Responde las 7 preguntas.';
    if (cur === 'experiencia' && (f.years === '' || f.weights === null)) return 'Responde las dos preguntas.';
    if (cur === 'objetivos') {
      if (!f.days.length) return 'Marca al menos un día disponible.';
      if (!f.goals.length) return 'Elige al menos un objetivo.';
      if (f.goals.includes('otros') && !f.other.trim()) return 'Cuéntanos tu otro objetivo.';
    }
    if (cur === 'ciclo' && f.cycle === null) return 'Dinos si quieres registrar tu ciclo.';
    if (cur === 'ciclo' && f.cycle && !f.lastPeriod) return 'Indica el primer día de tu última regla.';
    return null;
  }

  function next() {
    const v = validate();
    if (v) return setErr(new Error(v));
    setErr(null);
    setStep((s) => s + 1);
    window.scrollTo(0, 0);
  }

  async function finish() {
    if (!profile) return;
    setBusy(true);
    setErr(null);
    try {
      const parq: Record<string, boolean> = {};
      f.parq.forEach((v, i) => (parq[`q${i + 1}`] = Boolean(v)));
      const intake: Intake = {
        client_id: profile.id, first_name: f.first.trim(), last_name: f.last.trim(), birth_date: f.birth,
        height_cm: Number(f.height), weight_kg: Number(f.weight.replace(',', '.')), sex: f.sex || null,
        parq, parq_flag: f.parq.includes(true), years_experience: Number(f.years), used_weights: f.weights,
        available_days: f.days, goals: f.goals, goals_other: f.goals.includes('otros') ? f.other.trim() : null,
        track_cycle: f.sex === 'mujer' && Boolean(f.cycle)
      };
      if (intake.track_cycle) {
        const { error } = await supabase.from('cycle_settings').upsert({
          client_id: profile.id, last_period_start: f.lastPeriod, cycle_length: Number(f.cycleLen) || 28,
          period_length: Number(f.periodLen) || 5, hormonal_contraception: Boolean(f.contraception)
        });
        if (error) throw error;
      }
      await saveIntake(intake, `${intake.first_name} ${intake.last_name}`);
      await refresh();
    } catch (e) {
      setErr(e);
      setBusy(false);
    }
  }

  const YesNo = ({ v, on }: { v: YN; on: (x: boolean) => void }) => (
    <div className="opts">
      <Toggle on={v === true} onClick={() => on(true)}>Sí</Toggle>
      <Toggle on={v === false} onClick={() => on(false)}>No</Toggle>
    </div>
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><Logo size={20} /></div>
        <span className="tag num">Paso {step + 1} de {steps.length}</span>
      </header>
      <main style={{ paddingBottom: 40 }}>
        <div className="bar"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>

        {cur === 'datos' && (
          <section className="card stack">
            <div className="eyebrow">Registro inicial</div>
            <h2 className="h2">Hola, cuéntanos sobre ti</h2>
            <div className="grid2">
              <div className="field"><label>Nombre</label><input value={f.first} onChange={(e) => set('first', e.target.value)} /></div>
              <div className="field"><label>Apellidos</label><input value={f.last} onChange={(e) => set('last', e.target.value)} /></div>
            </div>
            <div className="field"><label>Fecha de nacimiento</label><input type="date" value={f.birth} onChange={(e) => set('birth', e.target.value)} /></div>
            <div className="field">
              <span className="flabel">Sexo</span>
              <div className="opts">
                {(['mujer', 'hombre', 'otro'] as const).map((s) => (
                  <Toggle key={s} on={f.sex === s} onClick={() => set('sex', s)}>{s[0].toUpperCase() + s.slice(1)}</Toggle>
                ))}
              </div>
            </div>
            <div className="grid2">
              <div className="field"><label>Altura (cm)</label><input inputMode="numeric" value={f.height} onChange={(e) => set('height', e.target.value)} /></div>
              <div className="field"><label>Peso (kg)</label><input inputMode="decimal" value={f.weight} onChange={(e) => set('weight', e.target.value)} /></div>
            </div>
          </section>
        )}

        {cur === 'parq' && (
          <section className="card stack">
            <div className="eyebrow">Cuestionario de salud · PAR-Q</div>
            <h2 className="h2">Antes de empezar</h2>
            {PARQ.map((q, i) => (
              <div className="field" key={i}>
                <span className="flabel">{i + 1}. {q}</span>
                <YesNo v={f.parq[i]} on={(x) => set('parq', f.parq.map((p, j) => (j === i ? x : p)))} />
              </div>
            ))}
            {f.parq.includes(true) && (
              <div className="alert">Has respondido «Sí» a alguna pregunta. Antes de empezar, consulta con tu médico. Tu entrenador te pedirá un informe y adaptará el programa.</div>
            )}
          </section>
        )}

        {cur === 'experiencia' && (
          <section className="card stack">
            <div className="eyebrow">Experiencia</div>
            <h2 className="h2">¿Cuánto has entrenado fuerza?</h2>
            <div className="field">
              <span className="flabel">Años de experiencia en fuerza</span>
              <div className="opts col">
                {[['0', 'Nunca o casi nunca'], ['0.5', 'Menos de 1 año'], ['1.5', '1 a 2 años'], ['3', '2 a 5 años'], ['6', 'Más de 5 años']].map(([v, l]) => (
                  <Toggle key={v} on={f.years === v} onClick={() => set('years', v)}>{l}</Toggle>
                ))}
              </div>
            </div>
            <div className="field"><span className="flabel">¿Has usado pesas (barra, mancuernas, kettlebell)?</span><YesNo v={f.weights} on={(x) => set('weights', x)} /></div>
          </section>
        )}

        {cur === 'objetivos' && (
          <section className="card stack">
            <div className="eyebrow">Disponibilidad y objetivos</div>
            <h2 className="h2">¿Qué días puedes entrenar?</h2>
            <div className="daypick">
              {WEEKDAYS.map((d) => <Toggle key={d.id} on={f.days.includes(d.id)} onClick={() => toggleIn('days', d.id)}>{d.short}</Toggle>)}
            </div>
            <h2 className="h2" style={{ marginTop: 8 }}>¿Qué quieres conseguir?</h2>
            <p className="muted mini" style={{ margin: 0 }}>Puedes elegir varios.</p>
            <div className="opts col">
              {GOALS.map((g) => <Toggle key={g.id} on={f.goals.includes(g.id)} onClick={() => toggleIn('goals', g.id)}>{g.label}</Toggle>)}
            </div>
            {f.goals.includes('otros') && (
              <div className="field"><label>Cuéntanos (por ejemplo, volver de una lesión)</label><textarea value={f.other} onChange={(e) => set('other', e.target.value)} /></div>
            )}
          </section>
        )}

        {cur === 'ciclo' && (
          <section className="card stack">
            <div className="eyebrow">Opcional · Solo lo ve tu entrenador</div>
            <h2 className="h2">Entrena según tu ciclo</h2>
            <p className="muted" style={{ margin: 0 }}>Si registras tu ciclo menstrual, tu entrenador podrá adaptar cargas y volumen a cada fase.</p>
            <YesNo v={f.cycle} on={(x) => set('cycle', x)} />
            {f.cycle && (
              <>
                <div className="field"><label>Primer día de tu última regla</label><input type="date" value={f.lastPeriod} onChange={(e) => set('lastPeriod', e.target.value)} /></div>
                <div className="grid2">
                  <div className="field"><label>Duración del ciclo (días)</label><input inputMode="numeric" value={f.cycleLen} onChange={(e) => set('cycleLen', e.target.value)} /></div>
                  <div className="field"><label>Duración de la regla (días)</label><input inputMode="numeric" value={f.periodLen} onChange={(e) => set('periodLen', e.target.value)} /></div>
                </div>
                <div className="field"><span className="flabel">¿Usas anticonceptivo hormonal?</span><YesNo v={f.contraception} on={(x) => set('contraception', x)} /></div>
              </>
            )}
          </section>
        )}

        {cur === 'resumen' && (
          <section className="card stack">
            <div className="eyebrow">Todo listo</div>
            <h2 className="h2">Revisa tus datos</h2>
            <dl className="sum">
              <dt>Nombre</dt><dd>{f.first} {f.last}</dd>
              <dt>Nacimiento</dt><dd>{f.birth}</dd>
              <dt>Altura · peso</dt><dd>{f.height} cm · {f.weight} kg</dd>
              <dt>PAR-Q</dt><dd>{f.parq.includes(true) ? 'Revisar con médico' : 'Apto'}</dd>
              <dt>Días</dt><dd>{WEEKDAYS.filter((d) => f.days.includes(d.id)).map((d) => d.short).join(' · ')}</dd>
              <dt>Objetivos</dt><dd>{GOALS.filter((g) => f.goals.includes(g.id)).map((g) => g.label).join(', ')}</dd>
            </dl>
            <p className="muted mini" style={{ margin: 0 }}>Tu entrenador revisará tu registro y te asignará el programa.</p>
          </section>
        )}

        <ErrorBox error={err} />
        <div className="onb-nav">
          {step > 0 && <button className="btn btn-ghost" onClick={() => setStep((s) => s - 1)}>Atrás</button>}
          {cur === 'resumen'
            ? <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={finish}>{busy ? 'Guardando…' : 'Empezar'}</button>
            : <button className="btn btn-primary" style={{ flex: 1 }} onClick={next}>Siguiente</button>}
        </div>
        <button className="linkbtn" onClick={signOut}>Salir</button>
      </main>
    </div>
  );
}

// Ciclo menstrual: tarjeta diaria (fase, consejo y síntomas) y formulario de ajustes.
import { useState } from 'react';
import type { CycleDaily, CycleSettings, CycleStatus } from '../lib/types';
import { CYCLE_STATUS, CYCLE_SYMPTOMS, cyclePhase, localISO, MENO_SYMPTOMS, MENO_TIP, PHASES } from '../lib/util';

const NONE = 'Sin síntomas';

/** Tarjeta de Hoy. No muestra nada si no comparte la información. */
export function CycleCard({ settings, today, onSettings, onDaily }: {
  settings: CycleSettings | null;
  today: CycleDaily | undefined;
  onSettings: (p: Partial<CycleSettings>) => void;
  onDaily: (p: Partial<CycleDaily>) => void;
}) {
  const [confirmPeriod, setConfirmPeriod] = useState(false);
  const status = settings?.status ?? (settings ? 'ciclo' : null);
  if (!settings || !status || status === 'no_compartir') return null;
  const meno = status === 'menopausia' || status === 'posmenopausia';
  const ph = !meno ? cyclePhase(settings) : null;
  const symptoms = today?.symptoms ?? [];
  const list = meno ? MENO_SYMPTOMS : CYCLE_SYMPTOMS;

  const toggle = (s: string) => {
    let next: string[];
    if (s === NONE) next = symptoms.includes(NONE) ? [] : [NONE];
    else next = symptoms.includes(s) ? symptoms.filter((x) => x !== s) : [...symptoms.filter((x) => x !== NONE), s];
    onDaily({ symptoms: next });
  };
  /** Nueva regla: actualiza la fecha y ajusta la duración del ciclo con la media */
  const newPeriod = (iso: string) => {
    const prev = settings.last_period_start;
    const diff = prev ? Math.round((Date.parse(iso) - Date.parse(prev)) / 864e5) : 0;
    const patch: Partial<CycleSettings> = { last_period_start: iso };
    if (diff >= 21 && diff <= 45) patch.cycle_length = Math.round(((settings.cycle_length || 28) + diff) / 2);
    onSettings(patch);
    if (iso === localISO()) onDaily({ bleeding: true });
    setConfirmPeriod(false);
  };
  const periodToday = () => newPeriod(localISO());

  return (
    <section className={`card stack cycle-card ${ph?.phase ?? 'meno'}`}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <div className="eyebrow">{meno ? (status === 'menopausia' ? 'Menopausia' : 'Posmenopausia') : 'Tu ciclo'}</div>
          <div className="h2" style={{ fontSize: 20 }}>{meno ? '¿Cómo te encuentras hoy?' : ph ? PHASES[ph.phase].name : 'Indica tu última regla'}</div>
          {ph && <div className="muted mini">{ph.late ? `Día ${ph.day} · tu ciclo suele durar ${ph.len}` : `Día ${ph.day} de ${ph.len} · próxima regla en unos ${ph.nextIn} días`}</div>}
        </div>
        {ph && <PhaseRing day={ph.day} len={ph.len} />}
      </div>

      {ph?.late && (
        <div className="alert">
          <b>¿Te ha bajado ya?</b> Según tus fechas, tu regla debería haber llegado hace {ph.overdueDays} {ph.overdueDays === 1 ? 'día' : 'días'}.
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn btn-primary" style={{ padding: '8px 14px' }} onClick={periodToday}>Sí, hoy</button>
            <label className="btn btn-ghost" style={{ padding: '8px 14px' }}>
              Otro día
              <input type="date" className="sr-date" max={localISO()} onChange={(e) => e.target.value && newPeriod(e.target.value)} />
            </label>
          </div>
        </div>
      )}

      <p style={{ margin: 0 }}>{meno ? MENO_TIP : ph ? PHASES[ph.phase].tip : 'Para saber en qué fase estás, indica el primer día de tu última regla en tu perfil.'}</p>

      <div>
        <div className="label" style={{ marginBottom: 6 }}>{meno ? 'Hoy noto…' : '¿Algún síntoma hoy?'}</div>
        <div className="chips">
          {[...list, NONE].map((s) => (
            <button key={s} className="sym" aria-pressed={symptoms.includes(s)} onClick={() => toggle(s)}>{s}</button>
          ))}
        </div>
        {symptoms.length > 0 && <div className="muted mini" style={{ marginTop: 6 }}>Guardado. Tu entrenador lo tendrá en cuenta.</div>}
      </div>

      {!meno && !ph?.late && (
        confirmPeriod ? (
          <div className="row" style={{ gap: 8 }}>
            <span className="mini">¿Te ha bajado hoy?</span>
            <button className="btn btn-primary" style={{ padding: '6px 12px' }} onClick={periodToday}>Sí</button>
            <button className="btn btn-ghost" style={{ padding: '6px 12px' }} onClick={() => setConfirmPeriod(false)}>No</button>
          </div>
        ) : <button className="linkbtn" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setConfirmPeriod(true)}>Me ha bajado la regla hoy</button>
      )}
      <div className="muted mini">Solo lo ves tú y tu entrenador. Es una estimación a partir de tus fechas.</div>
    </section>
  );
}

function PhaseRing({ day, len }: { day: number; len: number }) {
  const r = 22, c = 2 * Math.PI * r;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden className="phase-ring">
      <circle cx="28" cy="28" r={r} className="track" />
      <circle cx="28" cy="28" r={r} className="prog" strokeDasharray={`${Math.min(1, day / len) * c} ${c}`} transform="rotate(-90 28 28)" />
      <text x="28" y="33" textAnchor="middle">{day}</text>
    </svg>
  );
}

export type CycleFormValue = { status: CycleStatus | null; last_period_start: string; cycle_length: string; period_length: string };

export const cycleFormFrom = (s: CycleSettings | null): CycleFormValue => ({
  status: s ? s.status ?? 'ciclo' : null,
  last_period_start: s?.last_period_start ?? '',
  cycle_length: String(s?.cycle_length ?? 28),
  period_length: String(s?.period_length ?? 5)
});

export function cycleFormError(v: CycleFormValue): string | null {
  if (!v.status) return 'Elige una opción sobre tu ciclo.';
  if (v.status === 'ciclo' && !v.last_period_start) return 'Indica el primer día de tu última regla.';
  return null;
}

export const cycleFormToRow = (v: CycleFormValue): Partial<CycleSettings> => ({
  status: v.status!,
  ...(v.status === 'ciclo'
    ? { last_period_start: v.last_period_start, cycle_length: Number(v.cycle_length) || 28, period_length: Number(v.period_length) || 5 }
    : {})
});

/** Elegir si comparte su ciclo, menopausia o posmenopausia, y las fechas */
export function CycleForm({ value, onChange }: { value: CycleFormValue; onChange: (v: CycleFormValue) => void }) {
  const set = <K extends keyof CycleFormValue>(k: K, x: CycleFormValue[K]) => onChange({ ...value, [k]: x });
  return (
    <div className="stack">
      <div className="opts-col" role="radiogroup" aria-label="Ciclo menstrual">
        {CYCLE_STATUS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value.status === o.id} className="opt opt-wide" aria-pressed={value.status === o.id} onClick={() => set('status', o.id)}>
            <b>{o.label}</b>
            <span className="mini">{o.hint}</span>
          </button>
        ))}
      </div>
      {value.status === 'ciclo' && (
        <>
          <div className="field"><label>Primer día de tu última regla</label><input type="date" max={localISO()} value={value.last_period_start} onChange={(e) => set('last_period_start', e.target.value)} /></div>
          <div className="grid2">
            <div className="field"><label>Duración del ciclo (días)</label><input inputMode="numeric" value={value.cycle_length} onChange={(e) => set('cycle_length', e.target.value)} /></div>
            <div className="field"><label>Duración de la regla (días)</label><input inputMode="numeric" value={value.period_length} onChange={(e) => set('period_length', e.target.value)} /></div>
          </div>
          <div className="muted mini">Si no lo sabes, deja 28 y 5: la app se irá ajustando cuando marques cada regla.</div>
        </>
      )}
    </div>
  );
}

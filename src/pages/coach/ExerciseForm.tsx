import { useMemo, useState } from 'react';
import { saveExercise } from '../../lib/api';
import type { Exercise } from '../../lib/types';
import { youtubeId } from '../../lib/util';
import { ErrorBox, Sheet } from '../../components/ui';

const KINDS = ['Fuerza', 'Core', 'Movilidad', 'Calentamiento', 'Accesorio', 'Pliometría', 'Cardio'];
const INTENSITY = ['RPE', 'RPE / %1RM', 'Reps', 'Tiempo', 'Distancia'];

function distinct(list: Exercise[], key: keyof Exercise, extra: string[] = []) {
  return [...new Set([...extra, ...list.map((e) => e[key]).filter(Boolean) as string[]])].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Alta o edición de un ejercicio de la biblioteca */
export function ExerciseForm({ initial, all, onClose, onSaved }: {
  initial?: Exercise; all: Exercise[]; onClose: () => void; onSaved: (e: Exercise) => void;
}) {
  const [f, setF] = useState<Partial<Exercise>>(initial ?? { laterality: 'Bilateral', intensity_type: 'RPE', level: 1 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const set = (k: keyof Exercise, v: unknown) => setF((s) => ({ ...s, [k]: v === '' ? null : v }));
  const lists = useMemo(() => ({
    pattern: distinct(all, 'pattern'), category: distinct(all, 'category', KINDS), equipment: distinct(all, 'equipment'),
    laterality: distinct(all, 'laterality', ['Bilateral', 'Unilateral']), intensity: distinct(all, 'intensity_type', INTENSITY)
  }), [all]);
  const others = all.filter((e) => e.id !== initial?.id).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const badVideo = f.video_url && !youtubeId(f.video_url);

  return (
    <Sheet onClose={onClose}>
      <div className="h2" style={{ fontSize: 20 }}>{initial?.id ? 'Editar ejercicio' : 'Nuevo ejercicio'}</div>
      <div className="field"><label htmlFor="ex-name">Nombre</label>
        <input id="ex-name" value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} placeholder="Ej.: Sentadilla búlgara con mancuernas" autoFocus /></div>
      <div className="grid2">
        <div className="field"><label htmlFor="ex-pat">Patrón</label>
          <input id="ex-pat" list="dl-pat" value={f.pattern ?? ''} onChange={(e) => set('pattern', e.target.value)} placeholder="Dominante rodilla" /></div>
        <div className="field"><label htmlFor="ex-cat">Categoría</label>
          <input id="ex-cat" list="dl-cat" value={f.category ?? ''} onChange={(e) => set('category', e.target.value)} /></div>
        <div className="field"><label htmlFor="ex-lat">Lateralidad</label>
          <input id="ex-lat" list="dl-lat" value={f.laterality ?? ''} onChange={(e) => set('laterality', e.target.value)} /></div>
        <div className="field"><label htmlFor="ex-eq">Material</label>
          <input id="ex-eq" list="dl-eq" value={f.equipment ?? ''} onChange={(e) => set('equipment', e.target.value)} placeholder="Mancuernas" /></div>
        <div className="field"><label htmlFor="ex-int">Intensidad</label>
          <input id="ex-int" list="dl-int" value={f.intensity_type ?? ''} onChange={(e) => set('intensity_type', e.target.value)} /></div>
        <div className="field"><label htmlFor="ex-lvl">Nivel (1-5)</label>
          <input id="ex-lvl" type="number" min={1} max={5} value={f.level ?? ''} onChange={(e) => set('level', e.target.value ? Number(e.target.value) : null)} /></div>
      </div>
      <div className="field"><label htmlFor="ex-vid">Vídeo de YouTube</label>
        <input id="ex-vid" value={f.video_url ?? ''} onChange={(e) => set('video_url', e.target.value.trim())} placeholder="https://youtu.be/…" />
        {badVideo && <span className="muted mini">No parece un enlace de YouTube; se guardará como enlace normal.</span>}</div>
      <div className="grid2">
        <div className="field"><label htmlFor="ex-reg">Regresión (más fácil)</label>
          <select id="ex-reg" value={f.regression_id ?? ''} onChange={(e) => set('regression_id', e.target.value)}>
            <option value="">Ninguna</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="ex-pro">Progresión (más difícil)</label>
          <select id="ex-pro" value={f.progression_id ?? ''} onChange={(e) => set('progression_id', e.target.value)}>
            <option value="">Ninguna</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></div>
      </div>
      <div className="field"><label htmlFor="ex-notes">Claves técnicas</label>
        <textarea id="ex-notes" value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} placeholder="Lo que verá el cliente como indicación por defecto" /></div>
      <datalist id="dl-pat">{lists.pattern.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="dl-cat">{lists.category.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="dl-lat">{lists.laterality.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="dl-eq">{lists.equipment.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="dl-int">{lists.intensity.map((x) => <option key={x} value={x} />)}</datalist>
      <ErrorBox error={err} />
      <div className="ex-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy || !f.name?.trim()} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const { id, name, pattern, category, laterality, equipment, level, intensity_type, notes, video_url, regression_id, progression_id } = f;
            const saved = await saveExercise({
              id, name: name!.trim(), pattern, category, laterality, equipment, level, intensity_type, notes, video_url,
              regression_id, progression_id, ...(initial?.id ? {} : { origin: 'App' })
            });
            onSaved(saved);
          } catch (e) { setErr(e); } finally { setBusy(false); }
        }}>{busy ? 'Guardando…' : 'Guardar ejercicio'}</button>
      </div>
    </Sheet>
  );
}

/** Buscador de ejercicios para el editor de programas (permite crear uno nuevo al vuelo) */
export function ExercisePicker({ all, current, title, allowNone, onPick, onClose }: {
  all: Exercise[]; current?: string | null; title: string; allowNone?: boolean;
  onPick: (id: string | null, created?: Exercise) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const list = all
    .filter((e) => !e.archived && (!q || norm(`${e.name} ${e.pattern ?? ''} ${e.equipment ?? ''}`).includes(norm(q))))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .slice(0, 80);
  if (creating)
    return <ExerciseForm all={all} initial={{ name: q } as Exercise} onClose={() => setCreating(false)} onSaved={(e) => onPick(e.id, e)} />;
  return (
    <Sheet onClose={onClose}>
      <div className="h2" style={{ fontSize: 20 }}>{title}</div>
      <div className="field"><input autoFocus placeholder="Buscar por nombre, patrón o material…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar ejercicio" /></div>
      <div className="pick-list">
        {allowNone && <button className="pick" onClick={() => onPick(null)}><b>Sin alternativa</b></button>}
        {list.map((e) => (
          <button key={e.id} className="pick" aria-pressed={e.id === current} onClick={() => onPick(e.id)}>
            <b>{e.name}</b><span className="muted mini">{[e.pattern, e.equipment].filter(Boolean).join(' · ')}{e.video_url ? '' : ' · sin vídeo'}</span>
          </button>
        ))}
        {list.length === 0 && <p className="muted">No hay ejercicios con «{q}».</p>}
      </div>
      <button className="btn btn-ghost" onClick={() => setCreating(true)}>+ Crear ejercicio nuevo{q ? ` «${q}»` : ''}</button>
    </Sheet>
  );
}

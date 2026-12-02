import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { copyProgram, getExercises, getProgram, listPrograms, setProgramArchived, updateExerciseVideo } from '../../lib/api';
import type { Exercise } from '../../lib/types';
import { ExerciseForm } from './ExerciseForm';
import { DAY_LETTERS, youtubeId } from '../../lib/util';
import { ErrorBox, Loading, PresChips, useLoad } from '../../components/ui';

export default function Library() {
  const [tab, setTab] = useState<'programas' | 'ejercicios'>('programas');
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="seg" style={{ maxWidth: 360 }}>
        <button aria-pressed={tab === 'programas'} onClick={() => setTab('programas')}>Programas</button>
        <button aria-pressed={tab === 'ejercicios'} onClick={() => setTab('ejercicios')}>Ejercicios y vídeos</button>
      </div>
      {tab === 'programas' ? <Programs /> : <Exercises />}
    </div>
  );
}

function Programs() {
  const [archived, setArchived] = useState(false);
  const progs = useLoad(() => listPrograms(archived), [archived]);
  const ex = useLoad(() => getExercises(), []);
  const nav = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const [week, setWeek] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const full = useLoad(async () => (open ? getProgram(open) : null), [open]);
  if (progs.loading && !progs.data) return <Loading />;
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id); setErr(null);
    try { await fn(); } catch (e) { setErr(e); } finally { setBusy(null); }
  };
  return (
    <div className="coach-grid two">
      <section className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <Link to="/panel/programas/nuevo" className="btn btn-primary sm">+ Nuevo programa</Link>
          <span style={{ flex: 1 }} />
          <button className="opt" aria-pressed={archived} onClick={() => { setArchived((a) => !a); setOpen(null); }}>Archivados</button>
        </div>
        <ErrorBox error={progs.error || err} />
        {progs.data?.length === 0 && <p className="muted">{archived ? 'No hay programas archivados.' : 'Aún no hay programas.'}</p>}
        {progs.data?.map((p) => (
          <div key={p.id} className="prog-row">
            <button className="letter" aria-label={`Ver ${p.name}`} onClick={() => setOpen(p.id)} style={open === p.id ? { background: 'var(--grad)', color: '#fff', border: 0 } : { border: 0, cursor: 'pointer' }}>{p.days_per_week}</button>
            <button className="info" style={{ background: 'none', border: 0, textAlign: 'left', cursor: 'pointer', color: 'inherit', font: 'inherit', padding: 0 }} onClick={() => setOpen(p.id)}>
              <div className="title">{p.name}</div><div className="sub muted mini">{[p.family, `${p.weeks} semanas`, p.level].filter(Boolean).join(' · ')}</div>
            </button>
            <span className="ed-tools">
              {!archived && <Link className="btn btn-ghost sm" to={`/panel/programas/${p.id}`}>Editar</Link>}
              {!archived && <button className="btn btn-ghost sm" disabled={busy === p.id} onClick={() => act(p.id, async () => {
                const id = await copyProgram(p.id, `${p.name} (copia)`);
                nav(`/panel/programas/${id}`);
              })}>Duplicar</button>}
              <button className="btn btn-ghost sm" disabled={busy === p.id} onClick={() => act(p.id, async () => {
                await setProgramArchived(p.id, !archived); if (open === p.id) setOpen(null); progs.reload();
              })}>{archived ? 'Recuperar' : 'Archivar'}</button>
            </span>
          </div>
        ))}
        {!archived && <p className="muted mini">Archivar oculta el programa de tus listas; quien ya lo hizo conserva su historial.</p>}
      </section>
      <section className="card stack">
        {!open ? <p className="muted">Elige un programa para ver sus sesiones.</p> : full.loading || !full.data ? <Loading /> : (
          <>
            <div className="row"><div className="h2" style={{ flex: 1 }}>{full.data.name}</div>
              {!archived && <Link className="btn btn-ghost sm" to={`/panel/programas/${full.data.id}`}>Editar</Link>}</div>
            <p className="muted mini" style={{ margin: 0 }}>{full.data.description}</p>
            <div className="weektabs">
              {Array.from({ length: full.data.weeks }, (_, i) => i + 1).map((w) => (
                <button key={w} className="weektab" aria-pressed={w === week} onClick={() => setWeek(w)}>Semana {w}</button>
              ))}
            </div>
            {full.data.days.map((d) => (
              <details key={d.id} className="sess">
                <summary><b>Día {DAY_LETTERS[d.position - 1]}</b>&nbsp;<span className="muted">{d.name.replace(/^DÍA [A-Z] — /, '')}</span></summary>
                {d.blocks.map((b) => (
                  <div key={b.id} style={{ marginTop: 10 }}>
                    <div className="kind-tag">{b.kind}</div>
                    <div style={{ fontWeight: 700 }}>{b.name}</div>
                    {b.items.map((it) => (
                      <div key={it.id} className="simple-item">
                        <span className="ex-idx">{it.order_label}</span>
                        <div className="grow">
                          <div>{ex.data?.get(it.exercise_id)?.name ?? it.exercise_id}
                            {!ex.data?.get(it.exercise_id)?.video_url && <span className="muted mini"> · sin vídeo</span>}</div>
                          <PresChips p={it.prescription.find((x) => x.week === week)} />
                          {it.notes && <div className="muted mini">{it.notes}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </details>
            ))}
          </>
        )}
      </section>
    </div>
  );
}

function Exercises() {
  const ex = useLoad(() => getExercises(), []);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Exercise | 'new' | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  if (ex.loading && !ex.data) return <Loading />;
  const list = [...(ex.data?.values() ?? [])].filter((e) =>
    (!q || e.name.toLowerCase().includes(q.toLowerCase()) || e.pattern?.toLowerCase().includes(q.toLowerCase())) && (!onlyMissing || !e.video_url));
  const missing = [...(ex.data?.values() ?? [])].filter((e) => !e.video_url).length;
  return (
    <section className="card stack">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: 1, minWidth: 200 }}><input placeholder="Buscar ejercicio o patrón…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <button className="opt" aria-pressed={onlyMissing} onClick={() => setOnlyMissing((s) => !s)}>Sin vídeo ({missing})</button>
        <button className="btn btn-primary sm" onClick={() => setForm('new')}>+ Nuevo ejercicio</button>
      </div>
      <p className="muted mini" style={{ margin: 0 }}>Pega el enlace de YouTube de cada ejercicio. Tus clientes lo verán dentro de la sesión.</p>
      <ErrorBox error={ex.error} />
      {list.map((e) => <ExRow key={`${e.id}-${e.video_url}`} e={e} onEdit={() => setForm(e)} />)}
      {form && (
        <ExerciseForm initial={form === 'new' ? undefined : form} all={[...(ex.data?.values() ?? [])]}
          onClose={() => setForm(null)} onSaved={() => { setForm(null); ex.reload(); }} />
      )}
    </section>
  );
}

function ExRow({ e, onEdit }: { e: Exercise; onEdit: () => void }) {
  const [url, setUrl] = useState(e.video_url ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const dirty = url !== (e.video_url ?? '');
  const bad = url && !youtubeId(url);
  return (
    <div className="lib-ex">
      <div><button className="linkish" style={{ fontSize: 15, color: 'var(--fg)', textAlign: 'left' }} onClick={onEdit}>{e.name} <span style={{ color: 'var(--accent)', fontSize: 13 }}>Editar</span></button><div className="muted mini">{e.pattern} · {e.category}{e.origin === 'Nuevo' ? ' · pendiente de revisar' : ''}</div></div>
      <input placeholder="https://youtu.be/…" value={url} onChange={(ev) => { setUrl(ev.target.value); setState('idle'); }} aria-label={`Vídeo de ${e.name}`} />
      <button className="btn btn-ghost" style={{ padding: '8px 14px' }} disabled={!dirty || state === 'saving'} onClick={async () => {
        setState('saving');
        try { await updateExerciseVideo(e.id, url.trim()); setState('saved'); } catch { setState('error'); }
      }}>{state === 'saving' ? '…' : state === 'saved' && !dirty ? 'Guardado' : state === 'error' ? 'Error' : bad ? 'Guardar (no es YouTube)' : 'Guardar'}</button>
    </div>
  );
}

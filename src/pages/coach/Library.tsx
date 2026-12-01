import { useState } from 'react';
import { getExercises, getProgram, listPrograms, updateExerciseVideo } from '../../lib/api';
import type { Exercise } from '../../lib/types';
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
  const progs = useLoad(listPrograms, []);
  const ex = useLoad(() => getExercises(), []);
  const [open, setOpen] = useState<string | null>(null);
  const [week, setWeek] = useState(1);
  const full = useLoad(async () => (open ? getProgram(open) : null), [open]);
  if (progs.loading && !progs.data) return <Loading />;
  return (
    <div className="coach-grid two">
      <section className="card">
        <ErrorBox error={progs.error} />
        {progs.data?.map((p) => (
          <button key={p.id} className="session simple-item" style={{ background: 'none' }} onClick={() => setOpen(p.id)}>
            <div className="letter" style={open === p.id ? { background: 'var(--grad)', color: '#fff' } : undefined}>{p.days_per_week}</div>
            <div className="info"><div className="title">{p.name}</div><div className="sub">{p.family} · {p.weeks} semanas · {p.level}</div></div>
          </button>
        ))}
      </section>
      <section className="card stack">
        {!open ? <p className="muted">Elige un programa para ver sus sesiones.</p> : full.loading || !full.data ? <Loading /> : (
          <>
            <div className="h2">{full.data.name}</div>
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
      </div>
      <p className="muted mini" style={{ margin: 0 }}>Pega el enlace de YouTube de cada ejercicio. Tus clientes lo verán dentro de la sesión.</p>
      <ErrorBox error={ex.error} />
      {list.map((e) => <ExRow key={e.id} e={e} />)}
    </section>
  );
}

function ExRow({ e }: { e: Exercise }) {
  const [url, setUrl] = useState(e.video_url ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const dirty = url !== (e.video_url ?? '');
  const bad = url && !youtubeId(url);
  return (
    <div className="lib-ex">
      <div><div style={{ fontWeight: 600 }}>{e.name}</div><div className="muted mini">{e.pattern} · {e.category}{e.origin === 'Nuevo' ? ' · pendiente de revisar' : ''}</div></div>
      <input placeholder="https://youtu.be/…" value={url} onChange={(ev) => { setUrl(ev.target.value); setState('idle'); }} aria-label={`Vídeo de ${e.name}`} />
      <button className="btn btn-ghost" style={{ padding: '8px 14px' }} disabled={!dirty || state === 'saving'} onClick={async () => {
        setState('saving');
        try { await updateExerciseVideo(e.id, url.trim()); setState('saved'); } catch { setState('error'); }
      }}>{state === 'saving' ? '…' : state === 'saved' && !dirty ? 'Guardado' : state === 'error' ? 'Error' : bad ? 'Guardar (no es YouTube)' : 'Guardar'}</button>
    </div>
  );
}

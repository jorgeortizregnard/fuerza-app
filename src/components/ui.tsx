import { useEffect, useState, type ReactNode } from 'react';
import type { Exercise, Prescription } from '../lib/types';
import { joinSeries, plateColor, repsLabel, youtubeId } from '../lib/util';

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <div className="logo">
      <img src="/icon.svg" alt="" style={{ width: size + 10, height: size + 10 }} />
      <b style={{ fontSize: size }}>FUERZA</b>
    </div>
  );
}

export function Loading({ text = 'Cargando…' }: { text?: string }) {
  return <div className="center">{text}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="error">{error instanceof Error ? error.message : String(error)}</div>;
}

/** Hook mínimo para cargar datos asíncronos */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fn()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

/** Resumen de un ejercicio: "10 · 8 · 6", "RPE 7-8-9", "70-75-80% 1RM", "≈ 50–60 kg" */
export function PresChips({ p, kgTarget }: { p?: Prescription; kgTarget?: (number | null)[] }) {
  if (!p) return null;
  const color = plateColor(p);
  const rpe = joinSeries(p.series, 'rpe');
  const pct = joinSeries(p.series, 'pct1rm');
  const kgs = (kgTarget ?? []).filter((x): x is number => x != null);
  const kgMin = Math.min(...kgs), kgMax = Math.max(...kgs);
  return (
    <div className="ex-pres">
      <span className="chip num">{repsLabel(p.series) || p.text}</span>
      {rpe && (
        <span className="chip num">
          {color && <i className="plate" style={{ background: color }} />}RPE {rpe}
        </span>
      )}
      {pct && <span className="chip num">{pct}% 1RM</span>}
      {kgs.length > 0 && <span className="chip num" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>≈ {kgMin === kgMax ? kgMin : `${kgMin}–${kgMax}`} kg</span>}
    </div>
  );
}

export function Video({ ex }: { ex?: Exercise }) {
  const [open, setOpen] = useState(false);
  const id = youtubeId(ex?.video_url);
  if (!ex?.video_url) return <div className="muted mini">Vídeo de ejecución próximamente.</div>;
  if (!id)
    return (
      <a className="yt" href={ex.video_url} target="_blank" rel="noreferrer">
        ▶ Ver vídeo de ejecución
      </a>
    );
  if (open)
    return (
      <iframe
        className="ytframe"
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`}
        title={ex.name}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
      />
    );
  return (
    <button className="video" onClick={() => setOpen(true)} style={{ backgroundImage: `linear-gradient(to top, rgba(0,0,0,.6), transparent), url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
      <span className="play">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="#3b3fd8"><path d="M8 5v14l11-7z" /></svg>
      </span>
      <span className="cap">Ver ejecución · {ex.name}</span>
    </button>
  );
}

export function Sheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        {children}
      </div>
    </div>
  );
}

export function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="opt" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

export const Icon = {
  chat: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>,
  timer: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>,
  home: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg>,
  cal: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  chart: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  user: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  check: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>,
  back: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
};

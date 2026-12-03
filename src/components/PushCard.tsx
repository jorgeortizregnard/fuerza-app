// Tarjeta para activar los avisos al móvil. compact: solo aparece si aún no están activos.
import { useState } from 'react';
import { disablePush, enablePush, usePush } from '../lib/push';

export default function PushCard({ userId, coach = false, compact = false }: { userId: string; coach?: boolean; compact?: boolean }) {
  const [state, setState] = usePush(userId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hidden, setHidden] = useState(() => { try { return compact && localStorage.getItem('fuerza:push-later') === '1'; } catch { return false; } });

  if (state === 'loading' || state === 'unsupported' || hidden) return null;
  if (compact && state !== 'off' && state !== 'ios-install') return null;

  const why = coach
    ? 'Te avisamos cuando un cliente te escriba o lleve días sin entrenar.'
    : 'Te avisamos cuando tu entrenador te responda y si llevas días sin entrenar.';

  const later = () => { try { localStorage.setItem('fuerza:push-later', '1'); } catch { /* sin almacenamiento */ } setHidden(true); };
  const run = async (f: () => Promise<typeof state>) => {
    setBusy(true);
    setErr('');
    try { setState(await f()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="card stack push-card">
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <span className="push-ic" aria-hidden>🔔</span>
        <div className="grow">
          <div style={{ fontWeight: 700 }}>Avisos al móvil{state === 'on' ? ': activados' : ''}</div>
          <div className="muted mini">{why}</div>
        </div>
      </div>
      {state === 'ios-install' && (
        <div className="mini">En iPhone, primero añade FUERZA a tu pantalla de inicio: botón <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>. Ábrela desde ahí y activa los avisos.</div>
      )}
      {state === 'denied' && (
        <div className="mini">Has bloqueado los avisos. Actívalos en los ajustes del móvil: Notificaciones › FUERZA (o en los permisos del navegador).</div>
      )}
      {state === 'off' && (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={() => run(() => enablePush(userId))}>{busy ? 'Activando…' : 'Activar avisos'}</button>
          {compact && <button className="btn btn-ghost" disabled={busy} onClick={later}>Ahora no</button>}
        </div>
      )}
      {state === 'on' && !compact && (
        <button className="linkbtn" style={{ alignSelf: 'flex-start', padding: 0 }} disabled={busy} onClick={() => run(disablePush)}>Desactivar en este móvil</button>
      )}
      {err && <div className="alert">{err}</div>}
    </section>
  );
}

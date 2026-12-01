import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClient } from './ClientApp';
import { cellState, currentWeek, DAY_LETTERS, dayTitle, fmtDate, nextSession, parseDate } from '../../lib/util';

export default function ProgramView() {
  const { data } = useClient();
  const nav = useNavigate();
  const { assignment: a, program: p, logs } = data;
  const [showRules, setShowRules] = useState(false);
  if (!a || !p)
    return (<><header className="topbar"><h1>Programa</h1></header><main><div className="card muted">Aún no tienes programa asignado.</div></main></>);

  const week = currentWeek(a, p.weeks);
  const next = nextSession(p, logs, week || 1);
  const start = parseDate(a.start_date);

  return (
    <>
      <header className="topbar"><h1>Programa</h1><span className="tag">{p.weeks} semanas</span></header>
      <main>
        <section className="card stack">
          <div className="eyebrow">{p.family}</div>
          <h2 className="h2">{p.name}</h2>
          <p className="muted" style={{ margin: 0 }}>{p.description}</p>
          <button className="linkbtn" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setShowRules((s) => !s)}>
            {showRules ? 'Ocultar' : 'Ver'} cómo funciona el programa
          </button>
          {showRules && <ul className="cues">{p.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
        </section>

        <div className="legend">
          <span><i style={{ background: 'var(--ok)' }} />Completada</span>
          <span><i style={{ background: 'var(--warn)' }} />A medias</span>
          <span><i style={{ background: 'var(--accent)' }} />Siguiente</span>
          <span><i style={{ background: 'var(--surface-2)' }} />Pendiente</span>
        </div>

        {Array.from({ length: p.weeks }, (_, i) => i + 1).map((w) => {
          const ws = new Date(start);
          ws.setDate(ws.getDate() + (w - 1) * 7);
          return (
            <section key={w} className="card stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="h2" style={{ fontSize: 17 }}>Semana {w}</div>
                <span className="muted mini">{w === week ? 'Esta semana · ' : ''}desde {fmtDate(ws.toISOString())}</span>
              </div>
              <div className="grid-weeks" style={{ gridTemplateColumns: `repeat(${p.days.length}, minmax(0,1fr))` }}>
                {p.days.map((d) => {
                  const st = cellState(logs, w, d.id, next);
                  return (
                    <button key={d.id} className={`cell ${st}`} onClick={() => nav(`/app/sesion/${w}/${d.id}`)}>
                      <b>Día {DAY_LETTERS[d.position - 1]}</b>
                      <span>{dayTitle(d.name)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
        {p.next_progression && <div className="alert info"><b>Siguiente paso:</b> {p.next_progression}</div>}
      </main>
    </>
  );
}

import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useClient } from './ClientApp';
import { adherence, currentWeek, DAY_LETTERS, dayTitle, fmtDate, nextSession } from '../../lib/util';
import { Logo } from '../../components/ui';
import { CycleCard } from '../../components/Cycle';
import PushCard from '../../components/PushCard';
import { useCycle } from '../../lib/cycle';
import { localISO } from '../../lib/util';

export default function Today() {
  const { profile } = useAuth();
  const cycle = useCycle(profile?.id);
  const pushCard = profile ? <PushCard userId={profile.id} compact /> : null;
  const cycleCard = (
    <CycleCard settings={cycle.data?.settings ?? null} today={cycle.data?.daily.find((d) => d.day === localISO())}
      onSettings={cycle.saveSettings} onDaily={cycle.saveDaily} />
  );
  const { data, unread } = useClient();
  const nav = useNavigate();
  const { assignment: a, program: p, logs } = data;
  const first = (profile?.full_name ?? '').split(' ')[0];

  const header = (
    <header className="topbar">
      <div className="brand"><Logo size={20} /></div>
    </header>
  );

  if (!a || !p)
    return (
      <>
        {header}
        <main>
          <div className="hello"><div className="avatar">{first[0] ?? '·'}</div><div><div className="eyebrow">Hola</div><div className="h2">{first}</div></div></div>
          <section className="hero">
            <div className="eyebrow">Tu programa</div>
            <h2>En preparación</h2>
            <p style={{ margin: 0, opacity: 0.92 }}>Tu entrenador está revisando tu registro y te asignará el programa muy pronto. Te aparecerá aquí.</p>
          </section>
          {pushCard}
          {cycleCard}
        </main>
      </>
    );

  const week = currentWeek(a, p.weeks);
  const next = nextSession(p, logs, week || 1);
  const completed = logs.filter((l) => l.completed_at);
  const adh = adherence(a, p, completed.length);
  const lastReply = [...logs].filter((l) => l.coach_reply).sort((x, y) => (y.coach_seen_at ?? '').localeCompare(x.coach_seen_at ?? ''))[0];
  const nextDay = next ? p.days.find((d) => d.id === next.dayId)! : null;
  const exCount = nextDay ? nextDay.blocks.filter((b) => b.kind === 'fuerza' || b.kind === 'accesorios').reduce((n, b) => n + b.items.length, 0) : 0;

  return (
    <>
      {header}
      <main>
        <div className="hello">
          <div className="avatar">{first[0] ?? '·'}</div>
          <div><div className="eyebrow">Hola</div><div className="h2">{first}</div></div>
        </div>

        {week === 0 ? (
          <section className="hero">
            <div className="eyebrow">{p.name}</div>
            <h2>Empiezas el {fmtDate(a.start_date, { day: 'numeric', month: 'long' })}</h2>
            <Link className="btn" to="/app/programa">Ver mi programa</Link>
          </section>
        ) : nextDay && next ? (
          <section className="hero">
            <div className="eyebrow">Semana {next.week} de {p.weeks} · Día {DAY_LETTERS[nextDay.position - 1]}</div>
            <h2>{dayTitle(nextDay.name)}</h2>
            <div className="hero-meta"><span>{exCount} ejercicios</span><span>{nextDay.blocks.length} bloques</span><span>{p.name}</span></div>
            <button className="btn" onClick={() => nav(`/app/sesion/${next.week}/${nextDay.id}`)}>
              {logs.some((l) => l.week === next.week && l.day_id === nextDay.id) ? 'Continuar sesión' : 'Empezar sesión'}
            </button>
          </section>
        ) : (
          <section className="hero">
            <div className="eyebrow">{p.name}</div>
            <h2>¡Programa completado!</h2>
            <p style={{ margin: 0 }}>Gran trabajo. Tu entrenador te preparará el siguiente bloque.</p>
          </section>
        )}

        {pushCard}
        {cycleCard}

        {unread > 0 && (
          <Link to="/app/chat" className="card coachnote msg-alert" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="avatar" style={{ width: 38, height: 38, fontSize: 15 }}>E</div>
            <div className="grow">
              <div className="eyebrow">Tu entrenador</div>
              <p style={{ margin: 0, fontWeight: 600 }}>Tienes {unread === 1 ? 'un mensaje nuevo' : `${unread} mensajes nuevos`}</p>
            </div>
            <span className="pill pill-today num">{unread}</span>
          </Link>
        )}

        <div className="kpis">
          <div className="kpi"><b className="num">{completed.length}</b><span>sesiones hechas</span></div>
          <div className="kpi"><b className="num">{adh == null ? '—' : `${adh}%`}</b><span>asistencia</span></div>
          <div className="kpi"><b className="num">{week || '—'}<small style={{ fontSize: 14 }}>/{p.weeks}</small></b><span>semana</span></div>
        </div>

        {(lastReply || a.coach_notes) && (
          <section className="card coachnote">
            <div className="avatar" style={{ width: 38, height: 38, fontSize: 15 }}>E</div>
            <div>
              <div className="eyebrow">Tu entrenador</div>
              <p>{lastReply?.coach_reply ?? a.coach_notes}</p>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

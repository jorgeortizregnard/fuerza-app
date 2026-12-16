import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import PushCard from '../../components/PushCard';
import { coachOverview, listPrograms } from '../../lib/api';
import { adherence, currentWeek, fmtDate } from '../../lib/util';
import { ErrorBox, Loading, useLoad } from '../../components/ui';

export default function Clients() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const [copied, setCopied] = useState(false);
  const { data, error, loading } = useLoad(async () => {
    const [o, programs] = await Promise.all([coachOverview(profile!.id), listPrograms()]);
    return { ...o, programs };
  }, [profile?.id]);

  const link = `${window.location.origin}/registro?codigo=${profile?.invite_code ?? ''}`;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const d = data!;

  const rows = d.clients.map((c) => {
    const intake = d.intakes.find((i) => i.client_id === c.id);
    const a = d.assignments.find((x) => x.client_id === c.id);
    const prog = a ? d.programs.find((p) => p.id === a.program_id) : undefined;
    const sess = d.sessions.filter((s) => s.client_id === c.id);
    const doneA = a ? sess.filter((s) => s.assignment_id === a.id && s.completed_at).length : 0;
    const adh = a && prog ? adherence(a, prog, doneA) : null;
    const last = sess.find((s) => s.completed_at);
    const pending = sess.filter((s) => s.completed_at && !s.coach_seen_at).length;
    return { c, intake, a, prog, adh, last, pending };
  });

  const status = (r: (typeof rows)[number]) => {
    if (!r.c.onboarded) return <span className="pill pill-next">Registro pendiente</span>;
    if (!r.a) return <span className="pill pill-warn">Sin programa</span>;
    if (r.adh == null) return <span className="pill pill-next">Empieza pronto</span>;
    if (r.adh >= 85) return <span className="pill pill-ok">Al día</span>;
    if (r.adh >= 65) return <span className="pill pill-warn">Atención</span>;
    return <span className="pill pill-hot">En riesgo</span>;
  };

  const totalPending = rows.reduce((n, r) => n + r.pending, 0);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div style={{ maxWidth: 560 }}><PushCard userId={profile!.id} coach compact /></div>
      <div className="kpis" style={{ maxWidth: 560 }}>
        <div className="kpi"><b className="num">{d.clients.filter((c) => c.active).length}</b><span>clientes</span></div>
        <div className="kpi"><b className="num">{d.assignments.length}</b><span>con programa</span></div>
        <div className="kpi"><b className="num">{totalPending}</b><span>feedback sin leer</span></div>
      </div>

      <section className="card stack">
        <div className="eyebrow">Invita a tus clientes</div>
        <p className="muted mini" style={{ margin: 0 }}>Envíales este enlace. Se registran, rellenan su registro inicial (con PAR-Q) y te aparecen aquí para asignarles programa.</p>
        <div className="copy">
          <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Enlace de invitación" />
          <button className="btn btn-primary" style={{ padding: '10px 16px' }} onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
        <div className="muted mini">Código: <b className="num">{profile?.invite_code}</b></div>
      </section>

      <section className="card">
        <div className="eyebrow" style={{ marginBottom: 8 }}>Clientes</div>
        {rows.length === 0 ? <p className="muted">Aún no hay clientes. Comparte el enlace de arriba.</p> : (
          <div className="scroll-x">
            <table className="tbl">
              <thead><tr><th>Cliente</th><th>Estado</th><th>Programa</th><th>Semana</th><th>Asistencia</th><th>Última sesión</th><th>PAR-Q</th><th>Feedback</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.c.id} className="click" onClick={() => nav(`/panel/cliente/${r.c.id}`)} style={{ opacity: r.c.active ? 1 : 0.5 }}>
                    <td style={{ fontWeight: 600 }}>{r.c.full_name || r.c.email}</td>
                    <td>{status(r)}</td>
                    <td className="mini">{r.prog?.name ?? '—'}</td>
                    <td className="num">{r.a && r.prog ? `${currentWeek(r.a, r.prog.weeks) || '—'}/${r.prog.weeks}` : '—'}</td>
                    <td className="num">{r.adh == null ? '—' : `${r.adh}%`}</td>
                    <td className="mini">{fmtDate(r.last?.completed_at)}</td>
                    <td>{r.intake ? (r.intake.parq_flag ? <span className="pill pill-hot">Revisar</span> : <span className="pill pill-ok">Apto</span>) : '—'}</td>
                    <td>{r.pending ? <span className="pill pill-today num">{r.pending} nuevo{r.pending > 1 ? 's' : ''}</span> : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

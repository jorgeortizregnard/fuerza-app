import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { getExercises, listClients, listInbox } from '../../lib/api';
import { fmtDate } from '../../lib/util';
import { ErrorBox, Icon, Loading, useLoad } from '../../components/ui';
import Chat from '../../components/Chat';

/** Bandeja del entrenador: una conversación por cliente, con dudas y vídeos */
export default function Inbox({ onRead }: { onRead?: () => void }) {
  const { id } = useParams();
  return id ? <Conversation clientId={id} onRead={onRead} /> : <List />;
}

function List() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const { data, error, loading } = useLoad(async () => {
    const clients = await listClients(profile!.id);
    const msgs = await listInbox(clients.map((c) => c.id));
    return { clients, msgs };
  }, [profile?.id]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const { clients, msgs } = data!;

  const rows = clients.map((c) => {
    const mine = msgs.filter((m) => m.client_id === c.id);
    return {
      c,
      last: mine[0],
      unread: mine.filter((m) => m.sender_id !== profile!.id && !m.read_at).length,
      videos: mine.filter((m) => m.sender_id !== profile!.id && m.video_path && !m.read_at).length
    };
  }).filter((r) => r.last).sort((a, b) => b.unread - a.unread || b.last!.created_at.localeCompare(a.last!.created_at));

  return (
    <div className="stack" style={{ gap: 16, maxWidth: 760 }}>
      <h1 className="h2">Mensajes</h1>
      <section className="card">
        {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Aún no hay mensajes. Cuando un cliente te escriba o te envíe un vídeo, aparecerá aquí.</p> : rows.map((r) => (
          <button key={r.c.id} className="inbox-row" onClick={() => nav(`/panel/mensajes/${r.c.id}`)}>
            <div className="avatar" style={{ width: 40, height: 40, fontSize: 15 }}>{(r.c.full_name || '?')[0]}</div>
            <div className="grow">
              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <b>{r.c.full_name || r.c.email}</b>
                <span className="muted mini">{fmtDate(r.last!.created_at)}</span>
              </div>
              <div className="muted mini inbox-preview">
                {r.last!.sender_id === profile!.id ? 'Tú: ' : ''}{r.last!.video_path ? '🎬 Vídeo' : ''}{r.last!.video_path && r.last!.body ? ' · ' : ''}{r.last!.body ?? ''}
              </div>
            </div>
            {r.videos > 0 && <span className="pill pill-warn num">🎬 {r.videos}</span>}
            {r.unread > 0 && <span className="pill pill-today num">{r.unread}</span>}
          </button>
        ))}
      </section>
    </div>
  );
}

function Conversation({ clientId, onRead }: { clientId: string; onRead?: () => void }) {
  const { profile } = useAuth();
  const { data, error, loading } = useLoad(async () => {
    const [clients, exercises] = await Promise.all([listClients(profile!.id), getExercises()]);
    return { client: clients.find((c) => c.id === clientId), exercises };
  }, [clientId]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const name = data!.client?.full_name || data!.client?.email || 'Cliente';
  return (
    <div className="stack coach-chat" style={{ gap: 12, maxWidth: 760 }}>
      <div className="row">
        <Link to="/panel/mensajes" className="back" aria-label="Volver">{Icon.back}</Link>
        <h1 className="h2" style={{ flex: 1 }}>{name}</h1>
        <Link to={`/panel/cliente/${clientId}`} className="btn btn-ghost" style={{ padding: '8px 14px' }}>Ver ficha</Link>
      </div>
      <Chat clientId={clientId} me={profile!.id} otherName={name.split(' ')[0]} exercises={data!.exercises}
        onRead={onRead} emptyText="Puedes escribirle o enviarle un vídeo con una corrección." />
    </div>
  );
}

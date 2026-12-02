// Conversación entre el cliente y su entrenador: texto y vídeos de ejecución.
// La usan las dos partes; la conversación es siempre la del cliente (client_id).
import { useEffect, useRef, useState } from 'react';
import { listMessages, markMessagesRead, MAX_VIDEO_MB, sendMessage, signedVideoUrls, uploadClientVideo } from '../lib/api';
import { isOffline } from '../lib/outbox';
import type { Exercise, Message } from '../lib/types';
import { ErrorBox, Loading } from './ui';

const POLL_MS = 15_000;

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Hoy';
  if (d.toDateString() === yest.toDateString()) return 'Ayer';
  return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export default function Chat({ clientId, me, otherName, exercises, exerciseOptions, initialExercise, onRead, emptyText }: {
  clientId: string;
  me: string;
  otherName: string;
  exercises: Map<string, Exercise>;
  /** Ejercicios para etiquetar un vídeo (los de su programa). Sin ellos no se muestra el selector. */
  exerciseOptions?: Exercise[];
  initialExercise?: string | null;
  onRead?: () => void;
  emptyText?: string;
}) {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [err, setErr] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [exId, setExId] = useState<string>(initialExercise ?? '');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  async function load() {
    if (isOffline()) return;
    try {
      const m = await listMessages(clientId);
      setMsgs(m);
      const missing = m.map((x) => x.video_path).filter((p): p is string => Boolean(p) && !urls.has(p!));
      if (missing.length) {
        const fresh = await signedVideoUrls(missing).catch(() => new Map<string, string>());
        setUrls((u) => new Map([...u, ...fresh]));
      }
      if (m.some((x) => x.sender_id !== me && !x.read_at)) {
        await markMessagesRead(clientId, me).catch(() => {});
        onRead?.();
      }
      setErr(null);
    } catch (e) {
      setErr(e);
    }
  }

  useEffect(() => {
    void load();
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    if (msgs && msgs.length !== lastCount.current) {
      lastCount.current = msgs.length;
      endRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [msgs]);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith('video/')) return setErr(new Error('Elige un archivo de vídeo.'));
    const mb = f.size / 1024 / 1024;
    if (mb > MAX_VIDEO_MB)
      return setErr(new Error(`Este vídeo ocupa ${Math.round(mb)} MB y el máximo es ${MAX_VIDEO_MB} MB. Graba solo 2 o 3 repeticiones (10-20 segundos) o recórtalo antes de enviarlo.`));
    setErr(null);
    setFile(f);
  }

  async function send() {
    if (busy || (!text.trim() && !file)) return;
    if (isOffline()) return setErr(new Error('Necesitas conexión para enviar mensajes. Tu texto se queda aquí escrito.'));
    setBusy(true);
    setErr(null);
    try {
      let video_path: string | null = null;
      if (file) {
        setProgress(0);
        video_path = await uploadClientVideo(clientId, file, setProgress);
      }
      const m = await sendMessage({ client_id: clientId, sender_id: me, body: text.trim() || null, video_path, exercise_id: exId || null });
      if (video_path && file) {
        const local = URL.createObjectURL(file);
        setUrls((u) => new Map(u).set(video_path!, local));
      }
      setMsgs((x) => [...(x ?? []), m]);
      setText('');
      setFile(null);
      setExId('');
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (!msgs && !err) return <Loading text="Cargando mensajes…" />;
  const exName = (id: string | null) => (id ? exercises.get(id)?.name ?? id : null);
  let lastDay = '';

  return (
    <div className="chat">
      <div className="chat-list">
        {msgs?.length === 0 && (
          <div className="chat-empty card">
            <div className="h2" style={{ fontSize: 18 }}>Escribe a {otherName}</div>
            <p className="muted" style={{ margin: 0 }}>{emptyText ?? 'Pregunta tus dudas o envía un vídeo de tu ejecución.'}</p>
          </div>
        )}
        {msgs?.map((m) => {
          const day = dayLabel(m.created_at);
          const showDay = day !== lastDay;
          lastDay = day;
          const mine = m.sender_id === me;
          const ex = exName(m.exercise_id);
          return (
            <div key={m.id}>
              {showDay && <div className="chat-day">{day}</div>}
              <div className={`bubble-row ${mine ? 'mine' : 'theirs'}`}>
                <div className="bubble">
                  {ex && <div className="bubble-ex">🏋️ {ex}</div>}
                  {m.video_path && (urls.get(m.video_path)
                    ? <video className="bubble-video" src={urls.get(m.video_path)} controls playsInline preload="metadata" />
                    : <div className="bubble-video placeholder">Vídeo</div>)}
                  {m.body && <div className="bubble-text">{m.body}</div>}
                  <div className="bubble-meta">{timeLabel(m.created_at)}{mine && m.read_at ? ' · Leído' : ''}</div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} className="chat-end" />
      </div>

      <div className="composer">
        <ErrorBox error={err} />
        {file && (
          <div className="attach">
            <span className="attach-ic" aria-hidden>🎬</span>
            <div className="grow">
              <div className="attach-name">{file.name}</div>
              <div className="muted mini">{(file.size / 1024 / 1024).toFixed(1)} MB{progress != null ? ` · subiendo ${progress}%` : ''}</div>
              {progress != null && <div className="bar" style={{ marginTop: 4 }}><i style={{ width: `${progress}%`, background: 'var(--grad)' }} /></div>}
            </div>
            {!busy && <button className="linkbtn" onClick={() => setFile(null)}>Quitar</button>}
          </div>
        )}
        {exerciseOptions && (file || exId) && (
          <select className="ex-select" value={exId} onChange={(e) => setExId(e.target.value)} aria-label="Ejercicio del vídeo">
            <option value="">¿De qué ejercicio es?</option>
            {exerciseOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
        <div className="composer-row">
          <button className="attach-btn" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Adjuntar vídeo" title="Adjuntar vídeo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="14" height="12" rx="2" /><path d="M16 10l6-3v10l-6-3z" /></svg>
          </button>
          <input ref={fileRef} type="file" accept="video/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <textarea
            value={text} rows={1} placeholder={file ? 'Añade un comentario (opcional)' : 'Escribe tu mensaje…'}
            onChange={(e) => setText(e.target.value)} aria-label="Mensaje"
          />
          <button className="send-btn" onClick={send} disabled={busy || (!text.trim() && !file)} aria-label="Enviar">
            {busy ? '…' : <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5V14l9-2-9-2V3.5L22 12z" /></svg>}
          </button>
        </div>
      </div>
    </div>
  );
}

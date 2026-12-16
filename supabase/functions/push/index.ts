// Avisos al móvil de FUERZA (Web Push).
//  - action "key":     devuelve la clave pública VAPID (la crea la primera vez)
//  - action "message": aviso de mensaje nuevo en el chat (lo lanza un disparador de la base de datos)
//  - action "reply":   aviso de respuesta del entrenador al feedback de una sesión
//  - action "remind":  recordatorio diario a quien lleva días sin entrenar (lo lanza pg_cron)
// Cada aviso se registra en push_log y no se repite, así que llamarla de más no molesta a nadie.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const APP = 'https://fuerza-app-nine.vercel.app';
const REMIND_AFTER_DAYS = 5; // días sin entrenar para recordar
const REMIND_EVERY_DAYS = 3; // como mucho un recordatorio cada 3 días

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function keys() {
  const { data } = await db.from('push_config').select('public_key, private_key').eq('id', 1).maybeSingle();
  if (data) return data;
  const k = webpush.generateVAPIDKeys();
  await db.from('push_config').upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: 'id', ignoreDuplicates: true });
  const { data: again } = await db.from('push_config').select('public_key, private_key').eq('id', 1).single();
  return again!;
}

/** Marca el aviso como enviado. Devuelve false si ya se había enviado. */
async function once(user_id: string, kind: string, ref: string) {
  const { error } = await db.from('push_log').insert({ user_id, kind, ref });
  return !error;
}

async function send(userId: string, msg: { title: string; body: string; url: string; tag: string }) {
  const k = await keys();
  webpush.setVapidDetails(APP, k.public_key, k.private_key);
  const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 60 * 60 * 24 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // El móvil ya no acepta avisos (desinstalada o permiso quitado): la borramos
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
      else console.error('push', code, (e as Error).message);
    }
  }
  return sent;
}

const firstName = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || 'Tu cliente';
const preview = (t: string | null, video: boolean) => (t ? (t.length > 120 ? t.slice(0, 117) + '…' : t) : video ? '🎬 Te ha enviado un vídeo' : 'Mensaje nuevo');

async function onMessage(id: string) {
  const { data: m } = await db.from('messages').select('id, client_id, sender_id, body, video_path').eq('id', id).maybeSingle();
  if (!m) return { skipped: 'no message' };
  const { data: client } = await db.from('profiles').select('id, full_name, coach_id').eq('id', m.client_id).single();
  const fromClient = m.sender_id === m.client_id;
  const to = fromClient ? client?.coach_id : m.client_id;
  if (!to || !(await once(to, 'message', m.id))) return { skipped: 'dup' };
  const sent = fromClient
    ? await send(to, { title: `Mensaje de ${firstName(client?.full_name)}`, body: preview(m.body, Boolean(m.video_path)), url: `/panel/mensajes/${m.client_id}`, tag: `chat-${m.client_id}` })
    : await send(to, { title: 'Tu entrenador te ha respondido', body: preview(m.body, Boolean(m.video_path)), url: '/app/chat', tag: 'chat' });
  return { sent };
}

async function onReply(id: string) {
  const { data: s } = await db.from('session_logs').select('id, client_id, coach_reply').eq('id', id).maybeSingle();
  if (!s?.coach_reply) return { skipped: 'no reply' };
  const ref = `${s.id}:${s.coach_reply.length}:${s.coach_reply.slice(0, 40)}`;
  if (!(await once(s.client_id, 'reply', ref))) return { skipped: 'dup' };
  return { sent: await send(s.client_id, { title: 'Tu entrenador te ha respondido', body: preview(s.coach_reply, false), url: '/app', tag: `reply-${s.id}` }) };
}

async function remind() {
  const today = new Date();
  const day = today.toISOString().slice(0, 10);
  const { data: asg } = await db.from('assignments').select('client_id, start_date, programs(weeks)').eq('status', 'active');
  let reminded = 0;
  for (const a of asg ?? []) {
    const start = new Date(a.start_date + 'T00:00:00Z');
    const weeks = (a as { programs?: { weeks?: number } }).programs?.weeks ?? 0;
    if (start > today) continue;
    if (weeks && today.getTime() > start.getTime() + weeks * 7 * 864e5) continue; // programa terminado
    const { data: c } = await db.from('profiles').select('id, full_name, coach_id, active').eq('id', a.client_id).single();
    if (!c?.active) continue;
    const { data: last } = await db.from('session_logs').select('completed_at').eq('client_id', c.id).not('completed_at', 'is', null)
      .order('completed_at', { ascending: false }).limit(1).maybeSingle();
    const since = last?.completed_at ? new Date(last.completed_at) : start;
    const days = Math.floor((today.getTime() - since.getTime()) / 864e5);
    if (days < REMIND_AFTER_DAYS) continue;
    const { data: recent } = await db.from('push_log').select('id').eq('user_id', c.id).eq('kind', 'remind')
      .gte('sent_at', new Date(today.getTime() - REMIND_EVERY_DAYS * 864e5 + 36e5).toISOString()).limit(1);
    if (recent?.length || !(await once(c.id, 'remind', `${c.id}:${day}`))) continue;
    const never = !last?.completed_at;
    await send(c.id, {
      title: 'Hoy toca entrenar 💪',
      body: never ? 'Tu programa ya está listo. Abre FUERZA y haz tu primera sesión.' : `Hace ${days} días que no registras una sesión. Tu próximo entrenamiento te espera.`,
      url: '/app', tag: 'remind'
    });
    if (c.coach_id && (await once(c.coach_id, 'remind-coach', `${c.id}:${day}`)))
      await send(c.coach_id, {
        title: `${firstName(c.full_name)} lleva ${days} días sin entrenar`,
        body: never ? 'Aún no ha hecho ninguna sesión. Le hemos enviado un recordatorio.' : 'Le hemos enviado un recordatorio. Quizá le venga bien un mensaje tuyo.',
        url: `/panel/cliente/${c.id}`, tag: `remind-${c.id}`
      });
    reminded++;
  }
  return { reminded };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { action, id } = await req.json().catch(() => ({}));
    if (action === 'key') return json({ key: (await keys()).public_key });
    if (action === 'message' && id) return json(await onMessage(String(id)));
    if (action === 'reply' && id) return json(await onReply(String(id)));
    if (action === 'remind') return json(await remind());
    return json({ error: 'acción desconocida' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});

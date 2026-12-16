import { supabase, url as SB_URL, key as SB_KEY } from './supabase';
import type {
  Assignment, Exercise, FullProgram, Intake, Message, OneRepMax, Profile, Program, ProgramBlock, ProgramDay, ProgramItem, SessionLog, SetLog
} from './types';
import { normalizePres } from './util';

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

// ───────── Perfil ─────────
export async function getMyProfile(): Promise<Profile | null> {
  // getSession lee la sesión guardada en el móvil (getUser necesitaría conexión)
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  return check(await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle());
}

export async function getIntake(clientId: string): Promise<Intake | null> {
  return check(await supabase.from('client_intake').select('*').eq('client_id', clientId).maybeSingle());
}

/** El cliente actualiza su peso, días u objetivos. El peso nuevo queda también en su historial. */
export async function updateIntake(clientId: string, patch: Pick<Intake, 'weight_kg' | 'available_days' | 'goals' | 'goals_other'>, prevWeight: number | null) {
  check(await supabase.from('client_intake').update({ ...patch, updated_at: new Date().toISOString() }).eq('client_id', clientId));
  if (patch.weight_kg != null && patch.weight_kg !== prevWeight)
    check(await supabase.from('body_metrics').insert({ client_id: clientId, weight_kg: patch.weight_kg }));
}

export async function listWeights(clientId: string, limit = 6): Promise<{ measured_on: string; weight_kg: number }[]> {
  return check(await supabase.from('body_metrics').select('measured_on, weight_kg').eq('client_id', clientId).not('weight_kg', 'is', null)
    .order('measured_on', { ascending: false }).limit(limit));
}

export async function saveIntake(intake: Intake, fullName: string) {
  check(await supabase.from('client_intake').upsert({ ...intake, updated_at: new Date().toISOString() }));
  check(await supabase.from('profiles').update({ full_name: fullName, onboarded: true }).eq('id', intake.client_id));
}

// ───────── Biblioteca (con caché en memoria) ─────────
let exCache: Map<string, Exercise> | null = null;
export async function getExercises(force = false): Promise<Map<string, Exercise>> {
  if (exCache && !force) return exCache;
  const rows = check(await supabase.from('exercises').select('*').order('name'));
  exCache = new Map((rows as Exercise[]).map((e) => [e.id, e]));
  return exCache;
}

export async function updateExerciseVideo(id: string, url: string) {
  check(await supabase.from('exercises').update({ video_url: url || null, updated_at: new Date().toISOString() }).eq('id', id));
  if (exCache?.has(id)) exCache.get(id)!.video_url = url || null;
}

/** Plantillas (sin cliente). archived=true devuelve solo las archivadas. */
export async function listPrograms(archived = false): Promise<Program[]> {
  return check(
    await supabase.from('programs').select('*').is('client_id', null).eq('archived', archived).order('family').order('name')
  ) as Program[];
}

export async function setProgramArchived(id: string, archived: boolean) {
  check(await supabase.from('programs').update({ archived }).eq('id', id));
}

/** Copia completa de un programa. Con clientId, la copia es solo de ese cliente. */
export async function copyProgram(src: string, name?: string, clientId?: string): Promise<string> {
  const id = check(await supabase.rpc('copy_program', { src, new_name: name ?? null, for_client: clientId ?? null })) as string;
  return id;
}

/** Guarda un programa completo editado (crea, actualiza y borra días/bloques/ejercicios). */
export async function saveProgram(p: FullProgram): Promise<string> {
  const id = check(await supabase.rpc('save_program', { p })) as string;
  progCache.delete(id);
  return id;
}

export async function saveExercise(e: Partial<Exercise> & { name: string }): Promise<Exercise> {
  const row = { ...e, updated_at: new Date().toISOString() };
  if (!row.id) row.id = exerciseSlug(e.name);
  const saved = check(await supabase.from('exercises').upsert(row).select().single()) as Exercise;
  exCache?.set(saved.id, saved);
  return saved;
}

function exerciseSlug(name: string) {
  const base = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  return `${base || 'ejercicio'}_${Math.random().toString(36).slice(2, 6)}`;
}

const progCache = new Map<string, FullProgram>();
export async function getProgram(id: string): Promise<FullProgram> {
  if (progCache.has(id)) return progCache.get(id)!;
  const p = check(await supabase.from('programs').select('*').eq('id', id).single()) as Program;
  const days = check(await supabase.from('program_days').select('*').eq('program_id', id).order('position')) as ProgramDay[];
  const dayIds = days.map((d) => d.id);
  const blocks = (dayIds.length
    ? check(await supabase.from('program_blocks').select('*').in('day_id', dayIds).order('position'))
    : []) as ProgramBlock[];
  const blockIds = blocks.map((b) => b.id);
  const items = (blockIds.length
    ? check(await supabase.from('program_items').select('*').in('block_id', blockIds).order('position'))
    : []) as ProgramItem[];
  const full: FullProgram = {
    ...p,
    days: days.map((d) => ({
      ...d,
      blocks: blocks.filter((b) => b.day_id === d.id).map(({ rounds, ...b }: ProgramBlock & { rounds?: number | null }) => ({
        ...b,
        // Transición: formato antiguo → una fila por serie (se puede quitar tras la migración 20261216000001)
        items: items.filter((i) => i.block_id === b.id).map((i) => ({ ...i, prescription: i.prescription.map((x) => normalizePres(x, rounds)) }))
      }))
    }))
  };
  progCache.set(id, full);
  return full;
}

// ───────── Asignaciones ─────────
export async function getActiveAssignment(clientId: string): Promise<Assignment | null> {
  return check(
    await supabase.from('assignments').select('*').eq('client_id', clientId).eq('status', 'active').maybeSingle()
  ) as Assignment | null;
}

export async function listAssignments(clientId: string): Promise<Assignment[]> {
  return check(await supabase.from('assignments').select('*').eq('client_id', clientId).order('created_at', { ascending: false })) as Assignment[];
}

export async function assignProgram(clientId: string, templateId: string, startDate: string, mode: 'rpe' | 'pct1rm', notes: string) {
  // El cliente recibe su propia copia de la plantilla
  const programId = await copyProgram(templateId, undefined, clientId);
  // Cierra la asignación activa anterior y crea la nueva
  check(await supabase.from('assignments').update({ status: 'finished' }).eq('client_id', clientId).eq('status', 'active'));
  return check(
    await supabase.from('assignments')
      .insert({ client_id: clientId, program_id: programId, start_date: startDate, intensity_mode: mode, coach_notes: notes || null })
      .select().single()
  ) as Assignment;
}

export async function updateAssignment(id: string, patch: Partial<Assignment>) {
  check(await supabase.from('assignments').update(patch).eq('id', id));
}

// ───────── 1RM ─────────
export async function getOneRepMaxes(clientId: string): Promise<Map<string, OneRepMax>> {
  const rows = check(await supabase.from('one_rep_maxes').select('*').eq('client_id', clientId).order('tested_on', { ascending: false }).order('created_at', { ascending: false })) as OneRepMax[];
  const m = new Map<string, OneRepMax>();
  for (const r of rows) if (!m.has(r.exercise_id)) m.set(r.exercise_id, r);
  return m;
}

export async function addOneRepMax(clientId: string, exerciseId: string, kg: number) {
  check(await supabase.from('one_rep_maxes').insert({ client_id: clientId, exercise_id: exerciseId, kg }));
}

// ───────── Sesiones ─────────
export async function listSessionLogs(assignmentId: string): Promise<SessionLog[]> {
  return check(await supabase.from('session_logs').select('*').eq('assignment_id', assignmentId)) as SessionLog[];
}

export async function listClientSessions(clientId: string, limit = 50): Promise<SessionLog[]> {
  return check(
    await supabase.from('session_logs').select('*').eq('client_id', clientId).order('started_at', { ascending: false }).limit(limit)
  ) as SessionLog[];
}

export async function getOrCreateSession(a: Assignment, week: number, dayId: string): Promise<SessionLog> {
  const existing = check(
    await supabase.from('session_logs').select('*').eq('assignment_id', a.id).eq('week', week).eq('day_id', dayId).maybeSingle()
  ) as SessionLog | null;
  if (existing) return existing;
  return check(
    await supabase.from('session_logs').insert({ assignment_id: a.id, client_id: a.client_id, week, day_id: dayId }).select().single()
  ) as SessionLog;
}

export async function findSession(a: Assignment, week: number, dayId: string): Promise<SessionLog | null> {
  return check(
    await supabase.from('session_logs').select('*').eq('assignment_id', a.id).eq('week', week).eq('day_id', dayId).maybeSingle()
  ) as SessionLog | null;
}

export async function listSetLogs(sessionIds: string[]): Promise<SetLog[]> {
  if (!sessionIds.length) return [];
  return check(await supabase.from('set_logs').select('*').in('session_log_id', sessionIds).order('set_number')) as SetLog[];
}

/** Todas las series hechas por el cliente (en páginas de 1000, el máximo por consulta). */
export async function listClientSetLogs(clientId: string, exclude: string[] = []): Promise<SetLog[]> {
  const out: SetLog[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(
      await supabase.from('set_logs').select('*, session_logs!inner(client_id)')
        .eq('session_logs.client_id', clientId).eq('done', true)
        .order('created_at', { ascending: false }).range(from, from + 999)
    ) as (SetLog & { session_logs?: unknown })[];
    for (const { session_logs: _, ...r } of rows) if (!exclude.includes(r.session_log_id)) out.push(r);
    if (rows.length < 1000 || from >= 9000) return out;
  }
}

export async function saveSet(s: Omit<SetLog, 'id'>) {
  return check(
    await supabase.from('set_logs').upsert(s, { onConflict: 'session_log_id,item_id,set_number' }).select().single()
  ) as SetLog;
}

export async function deleteSet(sessionId: string, itemId: string, setNumber: number) {
  check(await supabase.from('set_logs').delete().eq('session_log_id', sessionId).eq('item_id', itemId).eq('set_number', setNumber));
}

export async function finishSession(id: string, rpe: number | null, feeling: number | null, feedback: string) {
  check(
    await supabase.from('session_logs')
      .update({ completed_at: new Date().toISOString(), session_rpe: rpe, feeling, feedback: feedback || null })
      .eq('id', id)
  );
}

export async function replyToSession(id: string, reply: string) {
  check(await supabase.from('session_logs').update({ coach_reply: reply || null, coach_seen_at: new Date().toISOString() }).eq('id', id));
}

export async function markSessionSeen(id: string) {
  check(await supabase.from('session_logs').update({ coach_seen_at: new Date().toISOString() }).eq('id', id));
}

// ───────── Entrenador ─────────
export async function listClients(coachId: string): Promise<Profile[]> {
  return check(await supabase.from('profiles').select('*').eq('coach_id', coachId).order('full_name')) as Profile[];
}

export async function getProfile(id: string): Promise<Profile> {
  return check(await supabase.from('profiles').select('*').eq('id', id).single()) as Profile;
}

export async function setClientActive(id: string, active: boolean) {
  check(await supabase.from('profiles').update({ active }).eq('id', id));
}

export async function coachOverview(coachId: string) {
  const clients = await listClients(coachId);
  const ids = clients.map((c) => c.id);
  if (!ids.length) return { clients, intakes: [] as Intake[], assignments: [] as Assignment[], sessions: [] as SessionLog[] };
  const [intakes, assignments, sessions] = await Promise.all([
    supabase.from('client_intake').select('*').in('client_id', ids).then(check),
    supabase.from('assignments').select('*').in('client_id', ids).eq('status', 'active').then(check),
    supabase.from('session_logs').select('*').in('client_id', ids).order('started_at', { ascending: false }).then(check)
  ]);
  return { clients, intakes: intakes as Intake[], assignments: assignments as Assignment[], sessions: sessions as SessionLog[] };
}

// ───────── Mensajes y vídeos del cliente ─────────
/** Tamaño máximo de vídeo que admite Supabase en el plan gratuito */
export const MAX_VIDEO_MB = 50;

export async function listMessages(clientId: string): Promise<Message[]> {
  return check(
    await supabase.from('messages').select('*').eq('client_id', clientId).order('created_at', { ascending: true }).limit(500)
  ) as Message[];
}

export async function sendMessage(m: Pick<Message, 'client_id' | 'sender_id' | 'body' | 'video_path' | 'exercise_id'>): Promise<Message> {
  return check(await supabase.from('messages').insert(m).select().single()) as Message;
}

/** Marca como leídos los mensajes que me han enviado en esta conversación */
export async function markMessagesRead(clientId: string, me: string) {
  check(
    await supabase.from('messages').update({ read_at: new Date().toISOString() })
      .eq('client_id', clientId).neq('sender_id', me).is('read_at', null)
  );
}

export async function unreadMessages(clientId: string, me: string): Promise<number> {
  const { count, error } = await supabase.from('messages').select('id', { count: 'exact', head: true })
    .eq('client_id', clientId).neq('sender_id', me).is('read_at', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Últimos mensajes de todos los clientes del entrenador (para la bandeja) */
export async function listInbox(clientIds: string[]): Promise<Message[]> {
  if (!clientIds.length) return [];
  return check(
    await supabase.from('messages').select('*').in('client_id', clientIds).order('created_at', { ascending: false }).limit(1000)
  ) as Message[];
}

export async function signedVideoUrls(paths: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!paths.length) return m;
  const { data, error } = await supabase.storage.from('client-videos').createSignedUrls(paths, 60 * 60 * 6);
  if (error) throw new Error(error.message);
  for (const r of data ?? []) if (r.signedUrl && r.path) m.set(r.path, r.signedUrl);
  return m;
}

/**
 * Sube un vídeo a la carpeta del cliente (client-videos/<cliente>/...).
 * Se hace con XHR para poder enseñar el progreso, que en vídeos grandes tarda.
 */
export async function uploadClientVideo(clientId: string, file: File, onProgress: (pct: number) => void): Promise<string> {
  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  const path = `${clientId}/${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID()}.${ext}`;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token || !SB_URL || !SB_KEY) throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SB_URL}/storage/v1/object/client-videos/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', SB_KEY!);
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Error ${xhr.status}`;
      try { msg = JSON.parse(xhr.responseText).message ?? msg; } catch { /* texto plano */ }
      if (xhr.status === 413 || /size|large/i.test(msg)) msg = `El vídeo es demasiado grande (máximo ${MAX_VIDEO_MB} MB).`;
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('No se pudo subir el vídeo. Revisa la conexión e inténtalo de nuevo.'));
    xhr.send(file);
  });
  return path;
}

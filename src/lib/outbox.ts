// Cola de cambios del cliente: cada serie, sesión y valoración se guarda primero
// en el móvil y se envía a Supabase en orden. Si no hay cobertura se queda en la
// cola y se reintenta al volver la conexión, así el cliente nunca pierde datos.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { SessionLog, SetLog } from './types';

type NewSession = Pick<SessionLog, 'id' | 'assignment_id' | 'client_id' | 'week' | 'day_id' | 'started_at'>;

export type Op =
  | { kind: 'session'; row: NewSession }
  | { kind: 'set'; row: Omit<SetLog, 'id'> }
  | { kind: 'delSet'; session_log_id: string; item_id: string; set_number: number }
  | { kind: 'orm'; row: { id: string; client_id: string; exercise_id: string; kg: number; tested_on: string; source: 'estimated' } }
  | { kind: 'upsert'; table: 'cycle_daily' | 'cycle_settings'; key: string; onConflict: string; row: Record<string, unknown> }
  | { kind: 'finish'; id: string; completed_at: string; session_rpe: number | null; feeling: number | null; feedback: string | null; cycle_phase?: string | null };

type Entry = Op & { tries?: number };

const QUEUE = 'fuerza:outbox';
const IDMAP = 'fuerza:idmap';
const EVENT = 'fuerza:outbox';
const MAX_TRIES = 8;

// ───────── almacenamiento local (siempre protegido: puede fallar en modo privado) ─────────
export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento: seguimos solo en memoria */
  }
}

/** Sin cobertura según el móvil: evitamos esperar a los reintentos de red. */
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

let memQueue: Entry[] | null = null;
const queue = (): Entry[] => (memQueue ??= readLocal<Entry[]>(QUEUE, []));
const save = (q: Entry[]) => {
  memQueue = q;
  writeLocal(QUEUE, q);
  window.dispatchEvent(new Event(EVENT));
};

/** Id real en el servidor de una sesión creada en el móvil (si ya existía otra). */
const idmap = () => readLocal<Record<string, string>>(IDMAP, {});
export const resolveId = (id: string) => idmap()[id] ?? id;

const setKey = (o: { session_log_id: string; item_id: string; set_number: number }) => `${o.session_log_id}|${o.item_id}|${o.set_number}`;

export function enqueue(op: Op) {
  let q = queue();
  // Solo cuenta el último cambio de cada serie o de cada valoración
  if (op.kind === 'set' || op.kind === 'delSet') {
    const k = setKey(op.kind === 'set' ? op.row : op);
    q = q.filter((e) => !((e.kind === 'set' && setKey(e.row) === k) || (e.kind === 'delSet' && setKey(e) === k)));
  }
  if (op.kind === 'finish') q = q.filter((e) => !(e.kind === 'finish' && e.id === op.id));
  if (op.kind === 'upsert') q = q.filter((e) => !(e.kind === 'upsert' && e.table === op.table && e.key === op.key));
  save([...q, op]);
  void flush();
}

export const pendingOps = (): Op[] => queue();

function isNetworkError(e: unknown) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const m = String((e as Error)?.message ?? e);
  return /fetch|network|load failed|timeout|offline|jwt|401/i.test(m);
}

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

async function run(op: Op) {
  switch (op.kind) {
    case 'session': {
      const r = op.row;
      const { data, error } = await supabase.from('session_logs').select('id')
        .eq('assignment_id', r.assignment_id).eq('week', r.week).eq('day_id', r.day_id).maybeSingle();
      check({ error });
      if (data && data.id !== r.id) {
        // Ya había una sesión para ese día (p. ej. desde otro dispositivo): usamos esa
        writeLocal(IDMAP, { ...idmap(), [r.id]: data.id });
        return;
      }
      if (!data) check(await supabase.from('session_logs').insert(r));
      return;
    }
    case 'set':
      check(await supabase.from('set_logs').upsert(
        { ...op.row, session_log_id: resolveId(op.row.session_log_id) },
        { onConflict: 'session_log_id,item_id,set_number' }
      ));
      return;
    case 'delSet':
      check(await supabase.from('set_logs').delete()
        .eq('session_log_id', resolveId(op.session_log_id)).eq('item_id', op.item_id).eq('set_number', op.set_number));
      return;
    case 'orm':
      check(await supabase.from('one_rep_maxes').upsert(op.row, { onConflict: 'id', ignoreDuplicates: true }));
      return;
    case 'upsert':
      check(await supabase.from(op.table).upsert(op.row, { onConflict: op.onConflict }));
      return;
    case 'finish':
      check(await supabase.from('session_logs')
        .update({
          completed_at: op.completed_at, session_rpe: op.session_rpe, feeling: op.feeling, feedback: op.feedback,
          ...(op.cycle_phase !== undefined ? { cycle_phase: op.cycle_phase } : {})
        })
        .eq('id', resolveId(op.id)));
      return;
  }
}

let flushing: Promise<void> | null = null;
let syncing = false;

/** Envía la cola en orden. Se para al primer fallo de red y lo reintenta más tarde. */
export function flush(): Promise<void> {
  if (flushing) return flushing;
  if (isOffline()) return Promise.resolve();
  const run1 = (async () => {
    await Promise.resolve(); // nunca terminar antes de quedar registrado en `flushing`
    syncing = true;
    window.dispatchEvent(new Event(EVENT));
    try {
      while (queue().length) {
        const head = queue()[0];
        try {
          await run(head);
          // Quitamos la operación hecha sin pisar las que se hayan añadido mientras tanto
          save(queue().filter((e) => e !== head));
        } catch (e) {
          if (isNetworkError(e)) break;
          const tries = (head.tries ?? 0) + 1;
          if (tries >= MAX_TRIES) {
            console.error('[FUERZA] Cambio descartado tras varios intentos', head, e);
            save(queue().filter((e) => e !== head));
          } else {
            save(queue().map((e) => (e === head ? { ...head, tries } : e)));
            break;
          }
        }
      }
    } finally {
      syncing = false;
      window.dispatchEvent(new Event(EVENT));
    }
  })();
  flushing = run1;
  void run1.finally(() => {
    if (flushing === run1) flushing = null;
  });
  return run1;
}

let started = false;
/** Reintenta al recuperar la conexión, al volver a la app y cada 20 s si hay pendientes. */
export function startOutbox() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void flush());
  setInterval(() => queue().length && void flush(), 20_000);
  void flush();
}

export function useOutbox() {
  const get = () => ({ pending: queue().length, online: navigator.onLine, syncing });
  const [s, setS] = useState(get);
  useEffect(() => {
    const on = () => setS(get());
    window.addEventListener(EVENT, on);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);
  return s;
}

/** Aplica sobre la lista de sesiones lo que aún no ha llegado al servidor. */
export function withPending(logs: SessionLog[], assignmentId: string): SessionLog[] {
  const out = logs.map((l) => ({ ...l }));
  for (const op of queue()) {
    if (op.kind === 'session' && op.row.assignment_id === assignmentId) {
      const exists = out.some((l) => l.id === op.row.id || (l.week === op.row.week && l.day_id === op.row.day_id));
      if (!exists)
        out.push({ ...op.row, completed_at: null, session_rpe: null, feeling: null, feedback: null, coach_reply: null, coach_seen_at: null });
    }
    if (op.kind === 'finish') {
      const l = out.find((x) => x.id === op.id || x.id === resolveId(op.id));
      if (l) Object.assign(l, { completed_at: op.completed_at, session_rpe: op.session_rpe, feeling: op.feeling, feedback: op.feedback });
    }
  }
  return out;
}

/** 1RM estimados que aún no han llegado al servidor */
export function pendingOrms(clientId: string) {
  return queue().flatMap((op) => (op.kind === 'orm' && op.row.client_id === clientId ? [op.row] : []));
}

/** Cambios pendientes de una tabla (para mostrarlos aunque aún no hayan llegado) */
export function pendingUpserts(table: 'cycle_daily' | 'cycle_settings') {
  return queue().flatMap((op) => (op.kind === 'upsert' && op.table === table ? [op.row] : []));
}

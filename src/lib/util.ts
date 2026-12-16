import type { Assignment, Prescription, ProgramItem, ProgramBlock, SessionLog, FullProgram, SetPlan } from './types';

export const DAY_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const WEEKDAYS = [
  { id: 'lun', short: 'L' }, { id: 'mar', short: 'M' }, { id: 'mie', short: 'X' }, { id: 'jue', short: 'J' },
  { id: 'vie', short: 'V' }, { id: 'sab', short: 'S' }, { id: 'dom', short: 'D' }
];
export const GOALS = [
  { id: 'bajar_peso', label: 'Bajar peso' },
  { id: 'ganar_musculo', label: 'Ganar masa muscular' },
  { id: 'salud', label: 'Salud' },
  { id: 'otros', label: 'Otros' }
];
export const PARQ = [
  '¿Te ha dicho alguna vez un médico que tienes un problema de corazón y que solo debes hacer la actividad física que él te recomiende?',
  '¿Sientes dolor en el pecho cuando haces actividad física?',
  'En el último mes, ¿has tenido dolor en el pecho estando en reposo?',
  '¿Pierdes el equilibrio por mareos o has perdido alguna vez el conocimiento?',
  '¿Tienes algún problema en huesos o articulaciones que podría empeorar con el ejercicio?',
  '¿Tomas actualmente medicación para la tensión arterial o para el corazón?',
  '¿Conoces alguna otra razón por la que no deberías hacer actividad física?'
];
export const FEELINGS = ['Muy mal', 'Mal', 'Normal', 'Bien', 'Genial'];

/** Nombre corto del día: "DÍA A — FULL BODY (Dominante de rodilla)" → "Dominante de rodilla" */
export function dayTitle(name: string): string {
  const m = name.match(/\(([^)]+)\)/);
  return m ? m[1] : name.replace(/^DÍA\s+[A-Z]\s+—\s+/i, '');
}

export function daysBetween(a: Date, b: Date): number {
  const d1 = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const d2 = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.floor((d2 - d1) / 86400000);
}

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Semana del programa según la fecha de inicio (1..weeks). 0 si aún no ha empezado. */
export function currentWeek(a: Assignment, weeks: number, now = new Date()): number {
  const d = daysBetween(parseDate(a.start_date), now);
  if (d < 0) return 0;
  return Math.min(weeks, Math.floor(d / 7) + 1);
}

export function presFor(item: ProgramItem, week: number): Prescription | undefined {
  return item.prescription.find((p) => p.week === week) ?? item.prescription[item.prescription.length - 1];
}

/** Número de series de un ejercicio */
export function setCount(p?: Prescription): number {
  return Math.max(1, p?.series.length ?? 1);
}

/** Lo que toca en la serie n (1, 2, 3…); si faltan, repite la última */
export function planFor(p: Prescription | undefined, n: number): SetPlan | undefined {
  return p?.series[n - 1] ?? p?.series[p.series.length - 1];
}

export function isLoggable(block: ProgramBlock): boolean {
  return block.kind === 'fuerza' || block.kind === 'accesorios';
}

export function round25(kg: number): number {
  return Math.round(kg / 2.5) * 2.5;
}

/** Color de "disco" según la intensidad (RPE o %1RM) */
export function plateColor(p?: Prescription): string | null {
  const levels = (p?.series ?? []).map((s) => s.rpe ?? (s.pct1rm ? (s.pct1rm >= 85 ? 9 : s.pct1rm >= 78 ? 8 : s.pct1rm >= 70 ? 7 : 6) : null))
    .filter((x): x is number => x != null);
  if (!levels.length) return null;
  const r = Math.max(...levels);
  if (r >= 9) return 'var(--plate-red)';
  if (r >= 8) return 'var(--plate-blue)';
  if (r >= 7) return 'var(--plate-yellow)';
  return 'var(--plate-green)';
}

export function youtubeId(url?: string | null): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}

export type CellState = 'done' | 'partial' | 'next' | 'todo';

/** Siguiente sesión pendiente: primera (semana, día) sin completar desde la semana actual hacia atrás no; la primera pendiente en orden. */
export function nextSession(program: FullProgram, logs: SessionLog[], week: number): { week: number; dayId: string } | null {
  const done = new Set(logs.filter((l) => l.completed_at).map((l) => `${l.week}:${l.day_id}`));
  const startWeek = Math.max(1, week);
  for (let w = startWeek; w <= program.weeks; w++) {
    for (const d of program.days) if (!done.has(`${w}:${d.id}`)) return { week: w, dayId: d.id };
  }
  return null;
}

export function cellState(logs: SessionLog[], week: number, dayId: string, next: { week: number; dayId: string } | null): CellState {
  const l = logs.find((x) => x.week === week && x.day_id === dayId);
  if (l?.completed_at) return 'done';
  if (next && next.week === week && next.dayId === dayId) return 'next';
  if (l) return 'partial';
  return 'todo';
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  if (!iso) return '—';
  const d = iso.length === 10 ? parseDate(iso) : new Date(iso);
  return d.toLocaleDateString('es-ES', opts);
}

export function age(birth: string | null): number | null {
  if (!birth) return null;
  const b = parseDate(birth);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

/** Adherencia: sesiones completadas / sesiones que tocaban hasta hoy */
export function adherence(a: Assignment, program: { days_per_week: number; weeks: number }, completed: number): number | null {
  const d = daysBetween(parseDate(a.start_date), new Date());
  if (d < 0) return null;
  const weeksElapsed = Math.min(program.weeks, d / 7);
  const due = Math.max(1, Math.floor(weeksElapsed * program.days_per_week));
  return Math.min(100, Math.round((completed / due) * 100));
}

/** Un valor por serie: "7" si todas iguales, "7-8-9" si cambian, null si ninguna lo tiene */
export function joinSeries(series: SetPlan[], k: keyof SetPlan): string | null {
  const vals = series.map((s) => s[k]);
  if (vals.every((v) => v == null || v === '')) return null;
  const txt = vals.map((v) => (v == null || v === '' ? '–' : String(v)));
  return txt.every((v) => v === txt[0]) ? txt[0] : txt.join('-');
}

/** Repeticiones para mostrar: "4 × 10", "10 · 8 · 6" o "10+10" (una sola serie) */
export function repsLabel(series: SetPlan[]): string {
  if (series.length <= 1) return series[0]?.reps ?? '';
  return series.every((s) => s.reps === series[0].reps)
    ? `${series.length} × ${series[0].reps ?? ''}`
    : series.map((s) => s.reps ?? '–').join(' · ');
}

/** Texto corto de una prescripción: "4x6 @7 · 75%", "10·8·6 @7-8-9" o "10+10" */
export function presText(series: SetPlan[]): string {
  const rpe = joinSeries(series, 'rpe');
  const pct = joinSeries(series, 'pct1rm');
  return repsLabel(series).replace(' × ', 'x').replace(/ · /g, '·') + (rpe ? ` @${rpe}` : '') + (pct ? ` · ${pct}%` : '');
}

/** Ajusta las prescripciones a N semanas (repite la última si faltan) y recalcula el texto */
export function fitWeeks(pres: Prescription[], weeks: number): Prescription[] {
  const last = pres[pres.length - 1] ?? { week: 1, series: [{ reps: '10', rpe: null, pct1rm: null }], text: '' };
  return Array.from({ length: weeks }, (_, i) => {
    const p = pres.find((x) => x.week === i + 1) ?? pres[i] ?? last;
    const series = p.series.map((s) => ({ ...s }));
    return { week: i + 1, series, text: presText(series) };
  });
}

/**
 * Transición: pasa una prescripción del formato antiguo ({sets, reps, rpe, pct1rm} + vueltas del bloque)
 * al de una fila por serie. Solo hace falta hasta ejecutar la migración 20261216000001; luego se puede borrar.
 */
export function normalizePres(raw: unknown, rounds?: number | null): Prescription {
  const r = raw as Partial<Prescription> & { sets?: number | null; reps?: string | null; rpe?: number | null; pct1rm?: number | null };
  if (Array.isArray(r.series)) return { week: Number(r.week) || 1, series: r.series, text: presText(r.series) };
  const n = Math.min(Math.max(r.sets ?? rounds ?? 1, 1), 20);
  const series = Array.from({ length: n }, () => ({ reps: r.reps ?? null, rpe: r.rpe ?? null, pct1rm: r.pct1rm ?? null }));
  return { week: Number(r.week) || 1, series, text: presText(series) };
}

/** Descanso del programa en segundos: 2' → 120, 1'30" → 90, 90" → 90, 90s → 90 */
export function parseRest(rest: string | null | undefined): number {
  const t = (rest ?? '').trim().toLowerCase().replace(/’|´/g, "'").replace(/''|”|″/g, '"');
  if (!t) return 0;
  const clock = t.match(/^(\d+):(\d{1,2})$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const m = t.match(/^(?:(\d+(?:[.,]\d+)?)\s*(?:'|min|m)\s*)?(?:(\d+)\s*(?:"|s|seg)?)?$/);
  if (!m || (!m[1] && !m[2])) return 0;
  const min = m[1] ? Number(m[1].replace(',', '.')) : 0;
  let sec = m[2] ? Number(m[2]) : 0;
  // Un número suelto: hasta 10 son minutos, más son segundos
  if (!m[1] && m[2] && !/["s]/.test(t) && sec <= 10) sec *= 60;
  return Math.round(min * 60 + sec);
}

export function fmtRest(rest: string | null | undefined): string {
  const s = parseRest(rest);
  if (!s) return rest ?? '';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m && r ? `${m}:${String(r).padStart(2, '0')} min` : m ? `${m} min` : `${r} s`;
}

// ───────── Récords ─────────
export interface PersonalRecord {
  exercise_id: string;
  kind: 'kg' | 'reps';
  kg: number;
  reps: number;
  /** Marca anterior que se ha superado */
  prevKg: number;
  prevReps: number;
}

type DoneSet = { exercise_id: string; kg: number | null; reps: string | null; done?: boolean };
export const repsOf = (r: string | null | undefined) => parseInt(r ?? '', 10) || 0;

/**
 * ¿Esta serie es un récord frente al historial? Dos tipos:
 * - de peso: más kg que nunca en ese ejercicio;
 * - de repeticiones: más reps que nunca con ese peso o más.
 * La primera vez que se hace un ejercicio no cuenta como récord.
 */
export function recordFor(history: DoneSet[], exerciseId: string, kg: number | null, reps: number): PersonalRecord | null {
  if (kg == null || kg <= 0 || reps <= 0) return null;
  const h = history.filter((s) => s.exercise_id === exerciseId && s.done !== false && s.kg != null && s.kg > 0 && repsOf(s.reps) > 0);
  if (!h.length) return null;
  const maxKg = Math.max(...h.map((s) => s.kg!));
  if (kg > maxKg) {
    const best = Math.max(...h.filter((s) => s.kg === maxKg).map((s) => repsOf(s.reps)));
    return { exercise_id: exerciseId, kind: 'kg', kg, reps, prevKg: maxKg, prevReps: best };
  }
  const atLeast = h.filter((s) => s.kg! >= kg);
  const maxReps = Math.max(...atLeast.map((s) => repsOf(s.reps)));
  if (reps > maxReps) return { exercise_id: exerciseId, kind: 'reps', kg, reps, prevKg: kg, prevReps: maxReps };
  return null;
}

/** Kg movidos: suma de kg × repeticiones de las series hechas */
export function tonnage(sets: DoneSet[]): number {
  return sets.filter((s) => s.done !== false && s.kg).reduce((t, s) => t + (s.kg ?? 0) * repsOf(s.reps), 0);
}

export const fmtKg = (n: number) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 1 })} kg`;

// ───────── 1RM estimado (tabla de cargas de la NSCA) ─────────
/**
 * NSCA Training Load Chart (adaptada de Landers, 1984): % del 1RM según las
 * repeticiones máximas completadas. La tabla no trae 11 reps: se interpola.
 */
export const NSCA_PCT: Record<number, number> = { 1: 100, 2: 95, 3: 93, 4: 90, 5: 87, 6: 85, 7: 83, 8: 80, 9: 77, 10: 75, 11: 72.5, 12: 70 };

/** 1RM estimado de una serie: kg ÷ %1RM de la tabla. Fuera de 1-12 reps no se estima. */
export function estimate1RM(kg: number | null | undefined, reps: number): number | null {
  const pct = NSCA_PCT[reps];
  if (!kg || kg <= 0 || !pct) return null;
  return Math.round((kg / (pct / 100)) * 2) / 2; // a 0,5 kg
}

/** Mejor 1RM estimado de un conjunto de series de un ejercicio */
export function best1RM(sets: { kg: number | null; reps: string | null }[]): number | null {
  let best: number | null = null;
  for (const s of sets) {
    const e = estimate1RM(s.kg, repsOf(s.reps));
    if (e != null && (best == null || e > best)) best = e;
  }
  return best;
}

/** Básicos que Jorge quiere seguir de cerca (si el cliente los tiene programados o los ha hecho) */
export const KEY_LIFTS: { key: string; label: string; kind: '1rm' | 'reps'; match: (e: { id: string; name: string }) => boolean }[] = [
  { key: 'power_clean', label: 'Power clean', kind: '1rm', match: (e) => /power clean|cargada de potencia/i.test(e.name) && !/hang|colgad/i.test(e.name) },
  { key: 'hang_power_clean', label: 'Hang power clean', kind: '1rm', match: (e) => /(hang|colgad).*(clean|cargada)|(clean|cargada).*(hang|colgad)/i.test(e.name) },
  { key: 'box_squat', label: 'Sentadilla al cajón', kind: '1rm', match: (e) => ['box_squat', 'front_box_squat'].includes(e.id) },
  { key: 'squat', label: 'Sentadilla libre', kind: '1rm', match: (e) => e.id === 'sentadilla_barra' || /^(back|front) squat$|sentadilla (trasera|frontal) con barra/i.test(e.name) },
  { key: 'deadlift', label: 'Peso muerto', kind: '1rm', match: (e) => e.id === 'peso_muerto_barra' },
  { key: 'hex_deadlift', label: 'Peso muerto con barra hexagonal', kind: '1rm', match: (e) => e.id === 'peso_muerto_hex' },
  { key: 'pullups', label: 'Dominadas (máximo de repeticiones)', kind: 'reps', match: (e) => e.id === 'dominada' }
];

/** Lunes de la semana de una fecha (clave de semana YYYY-MM-DD) */
export function weekKey(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/**
 * Racha: semanas seguidas cumpliendo al menos 2/3 de las sesiones semanales.
 * La semana en curso solo suma si ya está cumplida (no rompe la racha).
 */
export function streakWeeks(completedAt: string[], perWeek: number, now = new Date()): number {
  const need = Math.max(1, Math.ceil((perWeek * 2) / 3));
  const count = new Map<string, number>();
  for (const iso of completedAt) { const k = weekKey(new Date(iso)); count.set(k, (count.get(k) ?? 0) + 1); }
  const d = new Date(now);
  let streak = (count.get(weekKey(d)) ?? 0) >= need ? 1 : 0;
  for (;;) {
    d.setDate(d.getDate() - 7);
    if ((count.get(weekKey(d)) ?? 0) >= need) streak++;
    else return streak;
  }
}

// ───────── Ciclo menstrual ─────────
export const CYCLE_STATUS: { id: import('./types').CycleStatus; label: string; hint: string }[] = [
  { id: 'ciclo', label: 'Sí, quiero registrar mi ciclo', hint: 'Verás en qué fase estás y un consejo para entrenar cada día.' },
  { id: 'no_compartir', label: 'Prefiero no dar esta información', hint: 'Puedes cambiarlo cuando quieras desde tu perfil.' },
  { id: 'menopausia', label: 'Estoy en la menopausia', hint: 'Podrás anotar cómo te encuentras para que tu entrenador lo tenga en cuenta.' },
  { id: 'posmenopausia', label: 'Estoy en la posmenopausia', hint: 'Podrás anotar cómo te encuentras para que tu entrenador lo tenga en cuenta.' }
];
export const cycleStatusLabel = (s?: string | null) =>
  ({ ciclo: 'Registra su ciclo', no_compartir: 'Prefiere no compartirlo', menopausia: 'Menopausia', posmenopausia: 'Posmenopausia' } as Record<string, string>)[s ?? ''] ?? '—';

export type CyclePhaseId = 'menstrual' | 'folicular' | 'ovulatoria' | 'lutea';
export const PHASES: Record<CyclePhaseId, { name: string; tip: string }> = {
  menstrual: {
    name: 'Fase menstrual',
    tip: 'Escucha a tu cuerpo. Si notas dolor o poca energía, baja un punto el RPE o quita una serie: moverte suele sentar bien. Si te encuentras bien, entrena con normalidad.'
  },
  folicular: {
    name: 'Fase folicular',
    tip: 'Muchas mujeres se sienten con más energía en estos días. Buen momento para apretar y buscar tus mejores marcas si te encuentras bien.'
  },
  ovulatoria: {
    name: 'Fase ovulatoria',
    tip: 'Sueles tener buena energía. Cuida el calentamiento y la técnica, sobre todo en saltos, cambios de dirección y cargas altas.'
  },
  lutea: {
    name: 'Fase lútea',
    tip: 'Puede que el esfuerzo se note más y descanses peor. Hidrátate bien y, si hoy cuesta más, ajusta las cargas sin agobiarte: también cuenta.'
  }
};

export const MENO_TIP =
  'El entrenamiento de fuerza ayuda a cuidar tus huesos, tus músculos y tu descanso. Si hoy notas sofocos o cansancio, baja un poco la intensidad, hidrátate y no te saltes el calentamiento.';

export const CYCLE_SYMPTOMS = ['Dolor menstrual', 'Cansancio', 'Hinchazón', 'Dolor de cabeza', 'Sensibilidad en el pecho', 'Cambios de humor', 'He dormido mal', 'Antojos'];
export const MENO_SYMPTOMS = ['Sofocos', 'Sudores nocturnos', 'He dormido mal', 'Dolor articular', 'Cansancio', 'Cambios de humor', 'Niebla mental', 'Dolor de cabeza'];

/** Fecha local YYYY-MM-DD */
export function localISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Día del ciclo y fase estimada a partir de la última regla.
 * Ovulación estimada 14 días antes del final del ciclo; ventana ovulatoria de ±1 día.
 * Si el ciclo ya debería haber terminado, `late` es true (se le pregunta si le ha bajado).
 */
export function cyclePhase(c: { last_period_start: string | null; cycle_length: number | null; period_length: number | null }, today = new Date()) {
  if (!c.last_period_start) return null;
  const len = Math.min(45, Math.max(21, c.cycle_length || 28));
  const per = Math.min(10, Math.max(2, c.period_length || 5));
  const days = daysBetween(parseDate(c.last_period_start), today);
  if (days < 0) return null;
  const late = days >= len;
  // Si la regla se retrasa seguimos contando (no volvemos a empezar) y la fase es la lútea
  const day = days + 1;
  const ov = len - 14;
  const phase: CyclePhaseId = late ? 'lutea' : day <= per ? 'menstrual' : day < ov - 1 ? 'folicular' : day <= ov + 1 ? 'ovulatoria' : 'lutea';
  const nextIn = Math.max(0, len - days);
  return { day, len, phase, late, overdueDays: late ? days - len + 1 : 0, nextIn };
}

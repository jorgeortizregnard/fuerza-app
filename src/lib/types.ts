export type Role = 'coach' | 'client';
export type IntensityMode = 'rpe' | 'pct1rm';

export interface Profile {
  id: string;
  role: Role;
  full_name: string;
  email: string | null;
  coach_id: string | null;
  invite_code: string | null;
  intensity_mode: IntensityMode;
  onboarded: boolean;
  active: boolean;
  created_at: string;
}

export interface Intake {
  client_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  sex: 'mujer' | 'hombre' | 'otro' | null;
  parq: Record<string, boolean>;
  parq_flag: boolean;
  years_experience: number | null;
  used_weights: boolean | null;
  available_days: string[];
  goals: string[];
  goals_other: string | null;
  track_cycle: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  pattern: string | null;
  category: string | null;
  laterality: string | null;
  equipment: string | null;
  level: number | null;
  chain: string | null;
  intensity_type: string | null;
  notes: string | null;
  origin: string | null;
  video_url: string | null;
  regression_id: string | null;
  progression_id: string | null;
  core?: string | null;
  archived?: boolean;
}

/** Lo que toca en una serie: repeticiones e intensidad (RPE y/o %1RM) */
export interface SetPlan {
  reps: string | null;
  rpe: number | null;
  pct1rm: number | null;
}

/** Prescripción de una semana: una entrada por serie */
export interface Prescription {
  week: number;
  series: SetPlan[];
  text: string;
}

export interface ProgramItem {
  id: string;
  block_id: string;
  position: number;
  order_label: string | null;
  exercise_id: string;
  alternative_id: string | null;
  notes: string | null;
  prescription: Prescription[];
}

export interface ProgramBlock {
  id: string;
  day_id: string;
  position: number;
  name: string;
  kind: 'movilidad' | 'calentamiento' | 'fuerza' | 'accesorios' | string;
  rest: string | null;
  items: ProgramItem[];
}

export interface ProgramDay {
  id: string;
  program_id: string;
  position: number;
  name: string;
  focus: string | null;
  blocks: ProgramBlock[];
}

export interface Program {
  id: string;
  family: string | null;
  name: string;
  sex: string | null;
  level: string | null;
  days_per_week: number;
  weeks: number;
  description: string | null;
  next_progression: string | null;
  rules: string[];
  archived: boolean;
  client_id?: string | null;
  source_program_id?: string | null;
  updated_at?: string;
}

export interface FullProgram extends Program {
  days: ProgramDay[];
}

export interface Assignment {
  id: string;
  client_id: string;
  program_id: string;
  start_date: string;
  intensity_mode: IntensityMode;
  status: 'active' | 'finished' | 'paused';
  coach_notes: string | null;
  created_at: string;
}

export interface SessionLog {
  id: string;
  assignment_id: string;
  client_id: string;
  day_id: string;
  week: number;
  started_at: string;
  completed_at: string | null;
  session_rpe: number | null;
  feeling: number | null;
  feedback: string | null;
  coach_reply: string | null;
  coach_seen_at: string | null;
  cycle_phase?: string | null;
}

export interface SetLog {
  id: string;
  session_log_id: string;
  item_id: string;
  exercise_id: string;
  set_number: number;
  kg: number | null;
  reps: string | null;
  rpe: number | null;
  done: boolean;
}

export interface OneRepMax {
  id: string;
  client_id: string;
  exercise_id: string;
  kg: number;
  tested_on: string;
  source?: 'coach' | 'test' | 'estimated';
}

export interface Message {
  id: string;
  client_id: string;
  sender_id: string;
  body: string | null;
  video_path: string | null;
  exercise_id: string | null;
  session_log_id: string | null;
  read_at: string | null;
  created_at: string;
}

export type CycleStatus = 'ciclo' | 'no_compartir' | 'menopausia' | 'posmenopausia';

export interface CycleSettings {
  client_id: string;
  status?: CycleStatus;
  last_period_start: string | null;
  cycle_length: number | null;
  period_length: number | null;
  updated_at?: string;
}

export interface CycleDaily {
  client_id: string;
  day: string;
  bleeding: boolean | null;
  symptoms: string[];
  energy: number | null;
  notes: string | null;
}

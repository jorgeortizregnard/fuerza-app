// Ciclo menstrual de la clienta: ajustes y registro diario, con caché en el móvil
// y guardado por la cola (funciona sin cobertura).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { enqueue, isOffline, pendingUpserts, readLocal, writeLocal } from './outbox';
import type { CycleDaily, CycleSettings } from './types';
import { cyclePhase, localISO } from './util';

export type CycleData = { settings: CycleSettings | null; daily: CycleDaily[] };

export async function fetchCycle(clientId: string, days = 30): Promise<CycleData> {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const [s, d] = await Promise.all([
    supabase.from('cycle_settings').select('*').eq('client_id', clientId).maybeSingle(),
    supabase.from('cycle_daily').select('*').eq('client_id', clientId).gte('day', localISO(since)).order('day', { ascending: false })
  ]);
  if (s.error) throw new Error(s.error.message);
  if (d.error) throw new Error(d.error.message);
  return { settings: s.data as CycleSettings | null, daily: (d.data ?? []) as CycleDaily[] };
}

/** Une lo descargado con lo pendiente de enviar */
function overlay(clientId: string, data: CycleData): CycleData {
  let settings = data.settings;
  for (const r of pendingUpserts('cycle_settings')) if (r.client_id === clientId) settings = { ...(settings ?? {}), ...(r as unknown as CycleSettings) };
  const daily = [...data.daily];
  for (const r of pendingUpserts('cycle_daily')) {
    if (r.client_id !== clientId) continue;
    const i = daily.findIndex((x) => x.day === r.day);
    if (i >= 0) daily[i] = { ...daily[i], ...(r as unknown as CycleDaily) };
    else daily.unshift(r as unknown as CycleDaily);
  }
  return { settings, daily };
}

export function useCycle(clientId: string | undefined) {
  const key = `fuerza:cycle:${clientId}`;
  const [data, setData] = useState<CycleData | null>(() => (clientId ? readLocal<CycleData | null>(key, null) : null));
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!clientId) return;
    try {
      if (isOffline()) throw new Error('offline');
      const d = await fetchCycle(clientId);
      writeLocal(key, d);
      setData(overlay(clientId, d));
      setError(null);
    } catch (e) {
      const c = readLocal<CycleData | null>(key, null);
      if (c) setData(overlay(clientId, c));
      else if (!isOffline()) setError(e);
    }
  }, [clientId, key]);

  useEffect(() => { void load(); }, [load]);

  const saveSettings = (patch: Partial<CycleSettings>) => {
    if (!clientId) return;
    const row = { ...(data?.settings ?? {}), ...patch, client_id: clientId, updated_at: new Date().toISOString() };
    enqueue({ kind: 'upsert', table: 'cycle_settings', key: clientId, onConflict: 'client_id', row });
    setData((d) => ({ settings: row as CycleSettings, daily: d?.daily ?? [] }));
  };

  const saveDaily = (patch: Partial<CycleDaily> & { day?: string }) => {
    if (!clientId) return;
    const day = patch.day ?? localISO();
    const prev = data?.daily.find((x) => x.day === day);
    const row: CycleDaily = { client_id: clientId, day, bleeding: null, symptoms: [], energy: null, notes: null, ...prev, ...patch };
    enqueue({ kind: 'upsert', table: 'cycle_daily', key: `${clientId}|${day}`, onConflict: 'client_id,day', row: row as unknown as Record<string, unknown> });
    setData((d) => ({ settings: d?.settings ?? null, daily: [row, ...(d?.daily ?? []).filter((x) => x.day !== day)] }));
  };

  return { data, error, reload: load, saveSettings, saveDaily };
}

/** Fase que se guarda con cada sesión: la fase estimada, menopausia o posmenopausia. */
export function phaseTag(s: CycleSettings | null | undefined): string | null {
  const st = s ? s.status ?? 'ciclo' : null;
  if (!s || !st || st === 'no_compartir') return null;
  if (st !== 'ciclo') return st;
  return cyclePhase(s)?.phase ?? null;
}

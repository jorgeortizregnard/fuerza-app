// Avisos al móvil (Web Push): pedir permiso, suscribir este móvil y guardarlo en Supabase.
// Los avisos los envía la función «push» de Supabase cuando llega un mensaje o falta entrenar.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on' | 'loading';

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function registration() {
  if (!('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready);
}

export async function getPushState(): Promise<PushState> {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) return isIOS() && !standalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function save(userId: string, sub: PushSubscription) {
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert(
    { user_id: userId, endpoint: sub.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth },
    { onConflict: 'endpoint' }
  );
  if (error) throw new Error(error.message);
}

export async function enablePush(userId: string): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await registration();
  if (!reg) return 'unsupported';
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { data, error } = await supabase.functions.invoke('push', { body: { action: 'key' } });
    if (error || !data?.key) throw new Error('No se han podido activar los avisos. Inténtalo de nuevo más tarde.');
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.key) });
    } catch {
      throw new Error('Este móvil no ha dejado activar los avisos. Revisa que FUERZA tenga permiso de notificaciones y vuelve a intentarlo.');
    }
  }
  await save(userId, sub);
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  return 'off';
}

/** Estado de los avisos en este móvil. Si ya están activos, vuelve a guardar la suscripción por si cambió. */
export function usePush(userId: string | undefined) {
  const [state, setState] = useState<PushState>('loading');
  useEffect(() => {
    let alive = true;
    getPushState().then(async (s) => {
      if (!alive) return;
      setState(s);
      if (s === 'on' && userId) {
        const sub = await (await registration())?.pushManager.getSubscription();
        if (sub) await save(userId, sub).catch(() => {});
      }
    }).catch(() => alive && setState('unsupported'));
    return () => { alive = false; };
  }, [userId]);
  return [state, setState] as const;
}

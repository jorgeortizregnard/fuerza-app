import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { getMyProfile } from './api';
import type { Profile } from './types';
import { isOffline, readLocal, writeLocal } from './outbox';

const PROFILE_KEY = 'fuerza:profile';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      if (isOffline()) throw new Error('offline');
      const p = await getMyProfile();
      writeLocal(PROFILE_KEY, p ?? undefined);
      setProfile(p);
    } catch {
      // Sin conexión: usamos el perfil guardado de este mismo usuario
      const { data } = await supabase.auth.getSession();
      const cached = readLocal<Profile | null>(PROFILE_KEY, null);
      setProfile(cached && cached.id === data.session?.user.id ? cached : null);
    }
  }, []);

  useEffect(() => {
    // Si el servidor no responde, no dejamos la app en blanco: a los 8 s seguimos
    // con lo que haya guardado en el móvil (o la pantalla de entrada).
    let done = false;
    const giveUp = setTimeout(() => {
      if (!done) setLoading(false);
    }, 8000);
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        setSession(data.session);
        if (data.session) await refresh();
      })
      .catch(() => setSession(null))
      .finally(() => {
        done = true;
        clearTimeout(giveUp);
        setLoading(false);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s) refresh();
      else setProfile(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [refresh]);

  const signOut = async () => {
    await supabase.auth.signOut();
    writeLocal(PROFILE_KEY, undefined);
    setProfile(null);
  };

  return <Ctx.Provider value={{ session, profile, loading, refresh, signOut }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

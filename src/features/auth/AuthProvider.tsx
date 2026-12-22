import {
  createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { subjectQueryKeys } from '@/features/subjects/queryKeys';

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type SignUpResult = { requiresEmailConfirmation: boolean };

export type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  profileLoading: boolean;
  profileError: string | null;
  recovering: boolean;
  explicitSignOut?: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName?: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  requestReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
  updateName: (name: string) => Promise<Profile>;
  completeOnboarding: () => Promise<Profile>;
};

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('user_id', userId).single();
  if (error) throw error;
  return data;
}

async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

async function signUp(email: string, password: string, displayName?: string) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(), password,
    options: {
      emailRedirectTo: window.location.origin + '/',
      data: displayName?.trim() ? { display_name: displayName.trim() } : {},
    },
  });
  if (error) throw error;
  return { requiresEmailConfirmation: data.session === null };
}

async function requestReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: window.location.origin + '/reset-password',
  });
  if (error) throw error;
}

async function signOut() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const currentId = useRef<string | null>(null);
  const explicit = useRef(false);
  const [explicitSignOut, setExplicitSignOut] = useState(false);
  const client = useQueryClient();
  const userId = session?.user.id;
  const profile = useQuery({
    queryKey: ['profile', userId],
    queryFn: () => fetchProfile(userId!),
    enabled: !!userId,
    networkMode: 'always',
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    // INITIAL_SESSION, sign-in and token refresh share a single ordered source.
    // An independent getSession request could overwrite a newer auth event.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      const before = currentId.current;
      const after = next?.user.id ?? null;
      currentId.current = after;
      setExplicitSignOut(!after && explicit.current);
      if (after) explicit.current = false;
      if (before && before !== after) {
        client.removeQueries({ queryKey: subjectQueryKeys.user(before) });
        client.removeQueries({ queryKey: ['profile', before] });
        client.removeQueries({ queryKey: ['study', before] });
        client.removeQueries({ queryKey: ['reminders', before] });
      }
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      else if (!next || before !== after) setRecovering(false);
      setSession(next);
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, [client]);

  useEffect(() => {
    if (loading || !('caches' in window)) return;
    let stopped = false;
    let dispose: (() => void) | undefined;
    async function start() {
      if (!userId && !(await caches.has('sbh-device-v1'))) return;
      const {watchDevice} = await import('@/features/notifications/push');
      if (!stopped) dispose = watchDevice(userId);
    }
    void start().catch(() => {
      if (!userId && !stopped) void caches.delete('sbh-device-v1').catch(() => undefined);
    });
    return () => { stopped = true; dispose?.(); };
  }, [loading, userId]);

  const updatePassword = useCallback(async (password: string) => {
    if (!userId || userId !== currentId.current) throw new Error('Sign in again.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setRecovering(false);
  }, [userId]);

  const updateProfile = useCallback(async (changes: Partial<Pick<Profile,
    'display_name' | 'onboarding_status' | 'onboarding_completed_at'>>) => {
    if (!userId || userId !== currentId.current) throw new Error('Sign in again.');
    const { data, error } = await supabase.from('profiles').update(changes)
      .eq('user_id', userId).select('*').single();
    if (error) throw error;
    if (currentId.current === userId) client.setQueryData(['profile', userId], data);
    return data;
  }, [client, userId]);

  const { refetch } = profile;
  const value = useMemo<AuthContextValue>(() => ({
    session, user: session?.user ?? null, loading, recovering,
    profile: profile.data ?? null,
    profileLoading: !!userId && profile.isPending,
    profileError: profile.isError ? 'We couldn’t load your profile. Check your connection and retry.' : null,
    signIn, signUp, explicitSignOut, requestReset, updatePassword,
    signOut: async () => {
      explicit.current = true;
      try {
        if (userId && 'caches' in window) {
          await import('@/features/notifications/push').then(m => m.signOutDevice(userId))
            .catch(() => caches.delete('sbh-device-v1').catch(() => undefined));
        }
        await signOut();
      } finally { explicit.current = false; }
    },
    refreshProfile: async () => userId ? (await refetch()).data ?? null : null,
    updateName: (name) => updateProfile({ display_name: name.trim() || null }),
    completeOnboarding: () => updateProfile({
      onboarding_status: 'completed',
      onboarding_completed_at: new Date().toISOString(),
    }),
  }), [session, loading, recovering, explicitSignOut, profile.data, profile.isPending, profile.isError,
    updatePassword, userId, refetch, updateProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

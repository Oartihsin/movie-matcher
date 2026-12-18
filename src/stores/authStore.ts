import { create } from 'zustand';
import type { User, Session } from '@supabase/supabase-js';
import type { Profile } from '../types/app';
import { supabase } from '../lib/supabase';

interface AuthState {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAuthenticated: boolean;
  isProfileComplete: boolean;

  setSession: (session: Session | null, initializing?: boolean) => void;
  setProfile: (profile: Profile | null) => void;
  fetchProfile: () => Promise<Profile | null>;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  profile: null,
  loading: true,
  isAuthenticated: false,
  isProfileComplete: false,

  setSession: (session, initializing = false) =>
    set({
      session,
      user: session?.user ?? null,
      isAuthenticated: !!session?.user,
      loading: initializing && !!session?.user,
    }),

  setProfile: (profile) =>
    set({
      profile,
      isProfileComplete: !!profile && !profile.username.startsWith('user_'),
    }),

  fetchProfile: async () => {
    const { user } = get();
    if (!user) {
      set({ loading: false });
      return null;
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      if (__DEV__) console.error('Failed to fetch profile:', error);
      set({ loading: false });
      return null;
    }

    const profile = data as Profile | null;
    set({
      profile,
      isProfileComplete: !!profile && !profile.username.startsWith('user_'),
      loading: false,
    });
    return profile;
  },

  clearAuth: () =>
    set({
      user: null,
      session: null,
      profile: null,
      loading: false,
      isAuthenticated: false,
      isProfileComplete: false,
    }),
}));

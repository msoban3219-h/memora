import { create } from 'zustand';
import type { UserDto } from '@memora/shared';

interface AuthState {
  /** Kept in memory only. Scripts from another page load cannot read it, unlike localStorage. */
  accessToken: string | null;
  user: UserDto | null;
  /** offline: the page opened while the server was unreachable, so it is not known yet who is signed in. */
  status: 'loading' | 'in' | 'out' | 'offline';
  signIn: (accessToken: string, user: UserDto) => void;
  setUser: (user: UserDto) => void;
  signOut: () => void;
}
export const useAuth = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  status: 'loading',
  signIn: (accessToken, user) => set({ accessToken, user, status: 'in' }),
  setUser: (user) => set({ user }),
  signOut: () => set({ accessToken: null, user: null, status: 'out' }),
}));

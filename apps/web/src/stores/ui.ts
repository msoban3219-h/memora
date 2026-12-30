import { create } from 'zustand';
import type { THEMES } from '@memora/shared';

export type Theme = (typeof THEMES)[number];
export type AddTab = 'note' | 'file' | 'link';
const KEY = 'memora-theme';

function applyTheme(theme: Theme): void {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}
function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

interface UiState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  add: { open: boolean; tab: AddTab; files: File[]; collectionId?: string };
  openAdd: (tab?: AddTab, options?: { files?: File[]; collectionId?: string }) => void;
  closeAdd: () => void;
  /** A question typed elsewhere, waiting for the assistant page to open. */
  question: string | null;
}
export const useUi = create<UiState>((set) => ({
  theme: storedTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Private browsing can block storage. The theme still applies to this page.
    }
    applyTheme(theme);
    set({ theme });
  },
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  shortcutsOpen: false,
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  add: { open: false, tab: 'note', files: [] },
  openAdd: (tab = 'note', options = {}) =>
    set({ add: { open: true, tab, files: options.files ?? [], collectionId: options.collectionId } }),
  closeAdd: () => set((state) => ({ add: { ...state.add, open: false, files: [] } })),
  question: null,
}));

export function watchSystemTheme(): () => void {
  const system = matchMedia('(prefers-color-scheme: dark)');
  const update = () => applyTheme(useUi.getState().theme);
  system.addEventListener('change', update);
  return () => system.removeEventListener('change', update);
}

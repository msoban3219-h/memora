import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useUi } from '@/stores/ui';

export const GO_KEYS: Record<string, { to: string; label: string }> = {
  d: { to: '/app', label: 'Dashboard' },
  m: { to: '/app/memories', label: 'My memories' },
  a: { to: '/app/assistant', label: 'AI assistant' },
  c: { to: '/app/collections', label: 'Collections' },
  f: { to: '/app/favorites', label: 'Favorites' },
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function useShortcuts(): void {
  const navigate = useNavigate();
  useEffect(() => {
    let goUntil = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUi.getState();
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        ui.setPaletteOpen(!ui.paletteOpen);
        return;
      }
      // Single keys must never fire while someone is writing or using a dialog.
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTyping(event.target) ||
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')
      )
        return;
      const go = GO_KEYS[key];
      if (go && Date.now() < goUntil) {
        goUntil = 0;
        event.preventDefault();
        void navigate(go.to);
      } else if (key === 'g') goUntil = Date.now() + 1200;
      else if (key === 'n') {
        event.preventDefault();
        ui.openAdd('note');
      } else if (key === 'u') {
        event.preventDefault();
        ui.openAdd('file');
      } else if (key === '/') {
        event.preventDefault();
        ui.setPaletteOpen(true);
      } else if (key === '?') ui.setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);
}

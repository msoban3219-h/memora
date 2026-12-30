import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SettingsPage } from '@/screens/settings';

export const metadata: Metadata = { title: 'Settings' };

/** The screen is here and not in the pages, so that it stays open when the address changes: changing tabs keeps the keyboard focus. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <SettingsPage />
      {children}
    </>
  );
}

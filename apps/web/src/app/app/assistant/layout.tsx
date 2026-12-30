import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AssistantPage } from '@/screens/assistant';

export const metadata: Metadata = { title: 'AI assistant' };

/** The screen is here and not in the pages, so that it stays open when the address changes: a new conversation gets its address while the answer is still arriving. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <AssistantPage />
      {children}
    </>
  );
}

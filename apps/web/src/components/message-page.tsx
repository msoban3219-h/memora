import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from './ui';

export function MessagePage({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{text}</p>
        <div className="mt-6 flex justify-center gap-2">
          {action}
          <Button variant="outline" asChild>
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}

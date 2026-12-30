'use client';

import { ArrowRight } from 'lucide-react';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { TypeIcon } from '@/components/memory/type-icon';
import { Button } from '@/components/ui';
import { useAuth } from '@/stores/auth';

const steps = [
  {
    title: 'Save it',
    text: 'Write a note, drop in a PDF, Word file or screenshot, or paste a link. Memora reads the text for you, including scanned pages.',
  },
  {
    title: 'Forget it',
    text: 'Suggested tags, summaries and related memories keep things in order. You decide which suggestions to keep.',
  },
  {
    title: 'Ask for it',
    text: 'Search by meaning, or ask a question. Answers come from what you saved and show the source and page.',
  },
];
const promises = [
  ['Only yours', 'Every search and answer is limited to your own account.'],
  [
    'AI is a choice',
    'Nothing is sent to an AI service until you turn it on. Turning it off deletes what AI produced.',
  ],
  ['No guessing', 'If your memories do not hold the answer, Memora tells you so.'],
  ['Easy to leave', 'Export everything as Markdown or JSON, or delete your account, at any time.'],
];

export function LandingPage() {
  const signedIn = useAuth((state) => state.status === 'in');
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2">
          {signedIn ? (
            <Button asChild>
              <Link href="/app">Open Memora</Link>
            </Button>
          ) : (
            <>
              <Button variant="ghost" asChild>
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild>
                <Link href="/register">Create account</Link>
              </Button>
            </>
          )}
        </nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-20 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20 lg:pb-28">
          <div>
            <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight sm:text-5xl">
              You saved it somewhere. Ask Memora where.
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-pretty text-muted-foreground">
              Keep notes, documents, screenshots and links in one private place. Find them again by describing
              what you remember.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <Link href={signedIn ? '/app' : '/register'}>
                  {signedIn ? 'Open Memora' : 'Start saving'}
                  <ArrowRight />
                </Link>
              </Button>
            </div>
          </div>
          <Example />
        </section>
        <section className="border-y bg-surface">
          <ol className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-3">
            {steps.map((step) => (
              <li key={step.title}>
                <h2 className="text-lg font-semibold">{step.title}</h2>
                <p className="mt-2 text-pretty text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="max-w-md text-2xl font-semibold sm:text-3xl">
            A memory only works if you can trust it
          </h2>
          <dl className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {promises.map(([title, text]) => (
              <div key={title} className="border-t pt-4">
                <dt className="font-medium">{title}</dt>
                <dd className="mt-1 text-pretty text-muted-foreground">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <footer className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-muted-foreground sm:px-6">
          Memora, your personal digital memory
        </div>
      </footer>
    </div>
  );
}

/** An illustration of the assistant, labelled as an example. It is not user data. */
function Example() {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <m.figure
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="rounded-2xl border bg-surface p-5 shadow-pop sm:p-6"
        >
          <figcaption className="mb-5 text-xs text-muted-foreground">Example question</figcaption>
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-accent-foreground">
            Which three algorithms did I save last month?
          </p>
          <div className="mt-5 space-y-3 leading-relaxed">
            <p>Your lecture notes cover three:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Decision trees <Cite n={1} />
              </li>
              <li>
                Support vector machines <Cite n={1} />
              </li>
              <li>
                K-means clustering <Cite n={2} />
              </li>
            </ul>
          </div>
          <div className="mt-5 space-y-2 border-t pt-4 text-sm">
            <Source n={1} type="pdf" title="Machine learning, week 4" place="page 12" />
            <Source n={2} type="note" title="Exam revision" place="Clustering" />
          </div>
        </m.figure>
      </MotionConfig>
    </LazyMotion>
  );
}
const Cite = ({ n }: { n: number }) => (
  <span className="ml-0.5 rounded bg-accent px-1.5 text-xs font-medium text-accent-foreground">{n}</span>
);
const Source = ({
  n,
  type,
  title,
  place,
}: {
  n: number;
  type: 'pdf' | 'note';
  title: string;
  place: string;
}) => (
  <div className="flex items-center gap-3">
    <Cite n={n} />
    <TypeIcon type={type} className="size-7" />
    <span className="min-w-0 flex-1 truncate">{title}</span>
    <span className="text-muted-foreground">{place}</span>
  </div>
);

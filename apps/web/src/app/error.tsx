'use client';

import { MessagePage } from '@/components/message-page';
import { Button } from '@/components/ui';

export default function ErrorPage() {
  return (
    <MessagePage
      title="This page stopped working"
      text="Reload to try again. Your saved memories are safe."
      action={<Button onClick={() => window.location.reload()}>Reload</Button>}
    />
  );
}

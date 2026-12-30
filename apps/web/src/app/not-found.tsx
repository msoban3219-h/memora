'use client';

import { MessagePage } from '@/components/message-page';

export default function NotFound() {
  return <MessagePage title="Page not found" text="The address may be wrong, or the page has moved." />;
}

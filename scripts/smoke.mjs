// Checks a running installation from the outside: node scripts/smoke.mjs http://localhost:8080
// It creates one throwaway account and deletes it again.
import { randomUUID } from 'node:crypto';

const base = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '');
const password = randomUUID();
let token;
async function call(method, path, body) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? undefined : (await response.json()).data;
}
const step = (text) => console.log(`ok  ${text}`);

const page = await fetch(`${base}/login`);
if (!page.ok || !(await page.text()).includes('id="root"')) throw new Error('The web app did not load');
step('web app');
({ accessToken: token } = await call('POST', '/auth/register', {
  name: 'Smoke test',
  email: `smoke-${randomUUID()}@example.com`,
  password,
}));
step('sign-up');
try {
  const memory = await call('POST', '/memories', {
    type: 'note',
    title: 'Smoke test',
    content: 'The heliotrope blooms in June.',
  });
  const deadline = Date.now() + 30_000;
  for (let status; status !== 'completed';) {
    ({ status } = await call('GET', `/memories/${memory.id}/status`));
    if (status === 'failed' || Date.now() > deadline) throw new Error(`Processing ended as "${status}"`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  step('background processing');
  const { hits } = await call('GET', '/search?q=heliotrope&mode=keyword');
  if (hits[0]?.memory.id !== memory.id) throw new Error('Search did not find the note');
  step('search');
} finally {
  await call('DELETE', '/users/me', { password, confirm: 'DELETE' });
  step('account deleted');
}

// Prints or saves secrets. "node scripts/setup.mjs --print" shows new ones for a host such as Vercel.
// Without it, creates .env from .env.example with fresh random secrets. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const names = ['JWT_SECRET', 'FILE_URL_SECRET', 'ENCRYPTION_KEY', 'CRON_SECRET'];
const secret = () => randomBytes(48).toString('base64url');

if (process.argv.includes('--print')) {
  console.log(names.map((name) => `${name}=${secret()}`).join('\n'));
} else if (existsSync('.env')) {
  console.log('.env already exists, so nothing was changed.');
} else {
  const text = names.reduce(
    (all, name) => all.replace(new RegExp(`^${name}=$`, 'm'), `${name}=${secret()}`),
    readFileSync('.env.example', 'utf8'),
  );
  writeFileSync('.env', text, { mode: 0o600 });
  console.log('Created .env with new secrets. Add GEMINI_API_KEY to it to turn on AI features.');
}

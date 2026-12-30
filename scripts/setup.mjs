// Creates .env from .env.example with fresh random secrets. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists, so nothing was changed.');
} else {
  const secret = () => randomBytes(48).toString('base64url');
  const text = readFileSync('.env.example', 'utf8')
    .replace(/^JWT_SECRET=$/m, `JWT_SECRET=${secret()}`)
    .replace(/^FILE_URL_SECRET=$/m, `FILE_URL_SECRET=${secret()}`)
    .replace(/^ENCRYPTION_KEY=$/m, `ENCRYPTION_KEY=${secret()}`);
  writeFileSync('.env', text, { mode: 0o600 });
  console.log('Created .env with new secrets. Add GEMINI_API_KEY to it to turn on AI features.');
}

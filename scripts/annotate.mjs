// CI only: shows the end of a log as an error on the public run page. node scripts/annotate.mjs <title> <file>
import { readFileSync } from 'node:fs';

const [title, file] = process.argv.slice(2);
const text = readFileSync(file, 'utf8').trim().slice(-3500);
const escaped = text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A');
console.log(`::error title=${title}::${escaped}`);

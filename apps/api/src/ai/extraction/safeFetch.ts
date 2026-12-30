import dns from 'node:dns';
import type { LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, request } from 'undici';
import { PermanentJobError } from '../../utils/errors.js';

const MAX_REDIRECTS = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

/** Only ordinary public addresses. Blocks localhost, private networks and cloud metadata services. */
export function isPublicAddress(address: string): boolean {
  try {
    return ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}

/**
 * The check happens inside the socket's own DNS lookup, so the address that is checked is the address
 * that is used. Checking first and connecting later would allow the DNS answer to change in between.
 */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const blocked = addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address));
    if (blocked) return callback(new PermanentJobError('That address is not allowed'), '', 0);
    if (options.all) return callback(null, addresses);
    const first = addresses[0]!;
    callback(null, first.address, first.family);
  });
};

const agent = new Agent({ connect: { lookup: guardedLookup, timeout: 8_000 } });

export function assertFetchable(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new PermanentJobError('Only web addresses are supported');
  if (url.username || url.password) throw new PermanentJobError('Addresses with a login are not supported');
  if (url.port && url.port !== '80' && url.port !== '443')
    throw new PermanentJobError('That port is not allowed');
  // Literal IP addresses never reach the DNS lookup, so they are checked here.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(host) && !isPublicAddress(host))
    throw new PermanentJobError('That address is not allowed');
  return url;
}

/** Downloads a public HTML page with limits on redirects, time and size. */
export async function fetchPage(rawUrl: string): Promise<{ html: string; url: string }> {
  let url = assertFetchable(rawUrl);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await request(url, {
      dispatcher: agent,
      signal,
      headers: { 'user-agent': 'MemoraBot/1.0', accept: 'text/html,application/xhtml+xml' },
    });
    const { statusCode, headers, body } = response;
    if (statusCode >= 300 && statusCode < 400 && headers.location) {
      await body.dump();
      url = assertFetchable(new URL(String(headers.location), url).href);
      continue;
    }
    if (statusCode >= 500 || statusCode === 429) {
      await body.dump();
      throw new Error(`The website answered with ${statusCode}`);
    }
    if (statusCode >= 400) {
      await body.dump();
      throw new PermanentJobError(`The website answered with ${statusCode}`);
    }
    if (!/text\/html|application\/xhtml/i.test(String(headers['content-type'] ?? ''))) {
      body.destroy();
      throw new PermanentJobError('That address is not a web page. Download the file and upload it instead.');
    }
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of body) {
      const chunk = part as Buffer;
      size += chunk.length;
      if (size > MAX_BYTES) {
        body.destroy();
        throw new PermanentJobError('That page is too large');
      }
      parts.push(chunk);
    }
    return { html: Buffer.concat(parts).toString('utf8'), url: url.href };
  }
  throw new PermanentJobError('That address redirects too many times');
}

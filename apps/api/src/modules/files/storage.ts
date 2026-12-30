import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { safeEqual, sign } from '../../utils/crypto.js';

export const SIGNED_URL_SECONDS = 300;

interface UrlOptions {
  contentType: string;
  downloadName?: string;
}
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** A link that works for a few minutes. Callers must check ownership first. */
  signedUrl(key: string, options: UrlOptions): Promise<string>;
}

const disposition = (name?: string) =>
  name ? `inline; filename*=UTF-8''${encodeURIComponent(name)}` : 'inline';

class S3Storage implements Storage {
  private readonly client = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID ?? '', secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '' },
  });
  private readonly bucket = env.S3_BUCKET;

  async put(Key: string, Body: Buffer, ContentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key, Body, ContentType }));
  }
  async get(Key: string) {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key }));
    if (!result.Body) throw new Error('Stored file is empty');
    return Buffer.from(await result.Body.transformToByteArray());
  }
  async delete(Key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
  }
  signedUrl(Key: string, options: UrlOptions) {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key,
      ResponseContentType: options.contentType,
      ResponseContentDisposition: disposition(options.downloadName),
    });
    return getSignedUrl(this.client, command, { expiresIn: SIGNED_URL_SECONDS });
  }
}

const localRoot = path.resolve(env.LOCAL_STORAGE_DIR);
function localPath(key: string): string {
  const target = path.resolve(localRoot, key);
  if (!target.startsWith(localRoot + path.sep)) throw new Error('Invalid storage key');
  return target;
}

class LocalStorage implements Storage {
  async put(key: string, body: Buffer) {
    const target = localPath(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  get(key: string) {
    return readFile(localPath(key));
  }
  async delete(key: string) {
    await rm(localPath(key), { force: true });
  }
  async signedUrl(key: string, options: UrlOptions) {
    const payload = Buffer.from(
      JSON.stringify({
        k: key,
        t: options.contentType,
        n: options.downloadName,
        e: Date.now() + SIGNED_URL_SECONDS * 1000,
      }),
    ).toString('base64url');
    return `${env.API_URL}/api/v1/files/${payload}.${sign(payload, env.FILE_URL_SECRET)}`;
  }
}

/** Opens a file from a signed local link, or returns null if the link is invalid or expired. */
export function openLocalFile(token: string) {
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload, env.FILE_URL_SECRET))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    k: string;
    t: string;
    n?: string;
    e: number;
  };
  if (data.e < Date.now()) return null;
  return {
    stream: createReadStream(localPath(data.k)),
    contentType: data.t,
    disposition: disposition(data.n),
  };
}

let storage: Storage | null = null;
export const getStorage = (): Storage =>
  (storage ??= env.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage());

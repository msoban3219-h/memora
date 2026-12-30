import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import mongoose, { type Types } from 'mongoose';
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
  /** Only for storage that Memora serves itself. */
  open?(key: string): Readable;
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

/** A link to Memora itself. The signature proves that the owner was checked. */
async function ownUrl(key: string, options: UrlOptions): Promise<string> {
  const payload = Buffer.from(
    JSON.stringify({
      k: key,
      t: options.contentType,
      n: options.downloadName,
      e: Date.now() + SIGNED_URL_SECONDS * 1000,
    }),
  ).toString('base64url');
  return `${env.WEB_URL}/api/v1/files/${payload}.${sign(payload, env.FILE_URL_SECRET)}`;
}

const localRoot = path.resolve(/* turbopackIgnore: true */ env.LOCAL_STORAGE_DIR);
function localPath(key: string): string {
  const target = path.resolve(/* turbopackIgnore: true */ localRoot, key);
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
  signedUrl = ownUrl;
  open = (key: string) => createReadStream(localPath(key));
}

/**
 * Keeps files in MongoDB (GridFS). For hosts without a permanent disk, it needs no second service.
 * The free Atlas cluster is small, so use S3 for more than a demo.
 */
export class DatabaseStorage implements Storage {
  private get bucket() {
    return new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: 'files' });
  }
  // Keys are used as ids, so every file exists once.
  private id = (key: string) => key as unknown as Types.ObjectId;

  async put(key: string, body: Buffer, contentType: string) {
    await this.delete(key);
    await pipeline(
      Readable.from([body]),
      this.bucket.openUploadStreamWithId(this.id(key), key, { metadata: { contentType } }),
    );
  }
  async get(key: string) {
    return Buffer.concat(await this.open(key).toArray());
  }
  async delete(key: string) {
    const found = await this.bucket.find({ _id: this.id(key) }).hasNext();
    if (found) await this.bucket.delete(this.id(key));
  }
  signedUrl = ownUrl;
  open = (key: string): Readable => this.bucket.openDownloadStream(this.id(key));
}

/** Opens a file from a signed link, or returns null if the link is invalid or expired. */
export function openSignedFile(token: string) {
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload, env.FILE_URL_SECRET))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    k: string;
    t: string;
    n?: string;
    e: number;
  };
  const store = getStorage();
  if (data.e < Date.now() || !store.open) return null;
  return {
    stream: store.open(data.k),
    contentType: data.t,
    disposition: disposition(data.n),
  };
}

let storage: Storage | null = null;
const DRIVERS = { s3: S3Storage, database: DatabaseStorage, local: LocalStorage };
export const getStorage = (): Storage => (storage ??= new DRIVERS[env.STORAGE_DRIVER]());

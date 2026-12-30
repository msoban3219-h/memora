import { Types } from 'mongoose';
import { badRequest } from './errors.js';

/** Opaque pagination position: the sort value plus the id, which breaks ties. */
export function encodeCursor(value: Date | string, id: Types.ObjectId): string {
  const raw = value instanceof Date ? { d: value.toISOString() } : { s: value };
  return Buffer.from(JSON.stringify({ ...raw, id: id.toString() })).toString('base64url');
}

export function decodeCursor(cursor: string): { value: Date | string; id: Types.ObjectId } {
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as {
      d?: string;
      s?: string;
      id: string;
    };
    const value = raw.d !== undefined ? new Date(raw.d) : raw.s;
    if (typeof raw.id !== 'string' || !/^[a-f\d]{24}$/i.test(raw.id)) throw new Error();
    if (value instanceof Date ? Number.isNaN(value.getTime()) : typeof value !== 'string') throw new Error();
    return { value: value as Date | string, id: new Types.ObjectId(raw.id) };
  } catch {
    throw badRequest('Invalid cursor', 'INVALID_CURSOR');
  }
}

/** Filter for "everything after this cursor". */
export function afterCursor(field: string, cursor: string, direction: 1 | -1): Record<string, unknown> {
  const { value, id } = decodeCursor(cursor);
  const op = direction === 1 ? '$gt' : '$lt';
  return { $or: [{ [field]: { [op]: value } }, { [field]: value, _id: { [op]: id } }] };
}

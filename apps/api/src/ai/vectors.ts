import mongoose from 'mongoose';

const { Binary } = mongoose.mongo;

export const toBsonVector = (values: number[]) => Binary.fromFloat32Array(new Float32Array(values));

export function fromBsonVector(value: unknown): Float32Array | null {
  if (value instanceof Binary) return value.toFloat32Array();
  return null;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

/** Average of several vectors, scaled to length 1. Represents a whole memory without another API call. */
export function centroid(vectors: ArrayLike<number>[]): number[] {
  const sum = new Array<number>(vectors[0]?.length ?? 0).fill(0);
  for (const vector of vectors) for (let i = 0; i < sum.length; i++) sum[i]! += vector[i]!;
  const length = Math.sqrt(sum.reduce((total, value) => total + value * value, 0)) || 1;
  return sum.map((value) => value / length);
}

export interface RankedList<T> {
  source: string;
  items: T[];
  weight?: number;
}
export interface Fused<T> {
  item: T;
  score: number;
  sources: Set<string>;
}

/**
 * Reciprocal Rank Fusion. Vector and keyword scores use different scales and cannot be added together,
 * so only the position in each list counts: score = sum of weight / (60 + rank).
 */
export function fuseRankings<T>(lists: RankedList<T>[], key: (item: T) => string, k = 60): Fused<T>[] {
  const fused = new Map<string, Fused<T>>();
  for (const { source, items, weight = 1 } of lists) {
    const seen = new Set<string>();
    let rank = 0;
    for (const item of items) {
      const id = key(item);
      // A list may contain several chunks of one memory. Only the best one counts.
      if (seen.has(id)) continue;
      seen.add(id);
      rank++;
      const entry = fused.get(id) ?? { item, score: 0, sources: new Set<string>() };
      entry.score += weight / (k + rank);
      entry.sources.add(source);
      fused.set(id, entry);
    }
  }
  return [...fused.values()].sort((a, b) => b.score - a.score);
}

import type { NewsItem } from "./types.js";

const timeOf = (item: NewsItem) => new Date(item.pubDate).getTime();

export const byNewest = (a: NewsItem, b: NewsItem) => timeOf(b) - timeOf(a);

/**
 * Keeps the newest `perSource` items of every source, then the newest `total` overall.
 * Prevents prolific feeds from crowding quieter ones out of the payload.
 */
export const balanceSources = (items: NewsItem[], perSource: number, total: number): NewsItem[] => {
  const counts = new Map<string, number>();
  const kept: NewsItem[] = [];

  for (const item of [...items].sort(byNewest)) {
    const count = counts.get(item.sourceId) ?? 0;
    if (count >= perSource) continue;
    counts.set(item.sourceId, count + 1);
    kept.push(item);
  }

  return kept.slice(0, total);
};

/**
 * Reorders an already newest-first list so that no two neighbours share a key (the source),
 * staying as close to the original order as possible. Leftovers of the last key are appended.
 */
export const interleave = <T>(sorted: T[], keyOf: (entry: T) => string): T[] => {
  const queue = [...sorted];
  const mixed: T[] = [];

  while (queue.length > 0) {
    const previous = mixed.length ? keyOf(mixed[mixed.length - 1]) : undefined;
    const index = queue.findIndex((entry) => keyOf(entry) !== previous);
    const [next] = queue.splice(index === -1 ? 0 : index, 1);
    mixed.push(next);
  }

  return mixed;
};

/** Newest-first feed with no two neighbouring stories from the same source. */
export const mixFeed = (items: NewsItem[]): NewsItem[] =>
  interleave([...items].sort(byNewest), (item) => item.sourceId);

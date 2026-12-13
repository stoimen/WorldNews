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
 * Reorders a feed so that no two neighbouring stories come from the same source,
 * while staying as close to newest-first as possible. When only one source is left
 * its stories are appended in order.
 */
export const mixFeed = (items: NewsItem[]): NewsItem[] => {
  const queue = [...items].sort(byNewest);
  const mixed: NewsItem[] = [];

  while (queue.length > 0) {
    const previous = mixed.at(-1)?.sourceId;
    const index = queue.findIndex((item) => item.sourceId !== previous);
    const [next] = queue.splice(index === -1 ? 0 : index, 1);
    mixed.push(next);
  }

  return mixed;
};

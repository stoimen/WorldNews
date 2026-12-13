import { byNewest } from "./mix";
import type { NewsItem } from "./types";

/**
 * Groups stories about the same event from different outlets.
 *
 * Feeds are in English, German, French and Spanish, so plain word overlap is not enough.
 * Each title and summary is reduced to distinctive word stems (names, places, numbers survive
 * translation well), weighted by how rare they are across the whole feed (TF-IDF), and two stories
 * are linked when their vectors are close, they share enough rare stems, and they were published
 * within a couple of days of each other.
 */

export interface Story {
  id: string;
  /** The item shown on the card. */
  lead: NewsItem;
  /** Other coverage of the same story, newest first. */
  related: NewsItem[];
  /** Number of distinct outlets covering it, lead included. */
  sourceCount: number;
  /** Time of the newest item in the story. */
  latest: string;
}

const stopwords = new Set(
  `
  the and for are but not you all any can had her was one our out has have him his how its may new now
  old see two way who did get got let put say she too use with from that this they them then than there
  their what when where which while will would could should about after again also been before being
  between both during each into more most other over some such only own same just very here says said
  amid over under against says year years first last next week today news live latest update video watch
  der die das und ist ein eine einer eines einem einen nicht mit von dem den des auf für sich auch als
  nach bei aus wie zum zur bis über unter noch nur schon wird werden wurde wurden kann soll sollen hat
  haben sind sein war waren mehr gegen neue neuen ersten heute jahr jahre jahren uhr seit beim vor durch
  les des une dans pour sur par avec plus est sont aux ces son ses leur leurs qui que quoi dont mais
  apres avant entre sans sous selon contre nouvelle nouveau premier annee ans fait faire etre avoir
  los las del una por para con sin sobre entre tras ante desde hasta como mas pero sus este esta estos
  estas ese esa ser han hay fue nueva nuevo primer primera anos dia hoy tiene sido
  `
    .split(/\s+/)
    .filter(Boolean),
);

const stemLength = 5;
const titleWeight = 2;
const maxGapMs = 48 * 3_600_000;
const minSimilarity = 0.25;
const minSharedStems = 2;

export const stems = (text: string): string[] =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .split(/[^a-z0-9]+/)
    .filter((word) => (word.length >= 4 || /^\d{2,}$/.test(word)) && !stopwords.has(word))
    .map((word) => word.slice(0, stemLength));

type Vector = Map<string, number>;

const termCounts = (item: NewsItem): Vector => {
  const counts: Vector = new Map();
  const add = (words: string[], weight: number) => {
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + weight);
  };
  add(stems(item.title), titleWeight);
  add(stems(item.summary).slice(0, 40), 1);
  return counts;
};

const norm = (vector: Vector) => Math.sqrt([...vector.values()].reduce((sum, value) => sum + value * value, 0));

const pickLead = (items: NewsItem[], preferredSource?: string) => {
  const preferred = preferredSource ? items.filter((item) => item.sourceId === preferredSource) : [];
  const pool = preferred.length ? preferred : items;
  return pool.find((item) => item.imageUrl) ?? pool[0];
};

export const clusterStories = (items: NewsItem[], preferredSource?: string): Story[] => {
  const sorted = [...items].sort(byNewest);
  const counts = sorted.map(termCounts);

  const documentFrequency = new Map<string, number>();
  for (const vector of counts) {
    for (const term of vector.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }

  const total = sorted.length;
  const idf = (term: string) => Math.log((1 + total) / (1 + (documentFrequency.get(term) ?? 0)));
  // Stems in more than 1 in 12 stories ("trump", "berlin") cannot link two stories on their own.
  const rareCutoff = Math.log((1 + total) / (1 + Math.max(2, total / 12)));

  const vectors = counts.map((vector) => {
    const weighted: Vector = new Map();
    for (const [term, count] of vector) {
      const weight = count * idf(term);
      if (weight > 0) weighted.set(term, weight);
    }
    return weighted;
  });
  const norms = vectors.map(norm);
  const times = sorted.map((item) => new Date(item.pubDate).getTime());

  const pairScore = (a: number, b: number) => {
    if (Math.abs(times[a] - times[b]) > maxGapMs) return 0;
    if (sorted[a].link === sorted[b].link) return 1;

    let dot = 0;
    let rareShared = 0;
    const [small, large] = vectors[a].size < vectors[b].size ? [vectors[a], vectors[b]] : [vectors[b], vectors[a]];
    for (const [term, weight] of small) {
      const other = large.get(term);
      if (other === undefined) continue;
      dot += weight * other;
      if (idf(term) >= rareCutoff) rareShared += 1;
    }

    if (rareShared < minSharedStems || !norms[a] || !norms[b]) return 0;
    return dot / (norms[a] * norms[b]);
  };

  const scores = Array.from({ length: total }, () => new Float64Array(total));
  for (let a = 0; a < total; a += 1) {
    for (let b = a + 1; b < total; b += 1) {
      const score = pairScore(a, b);
      scores[a][b] = score;
      scores[b][a] = score;
    }
  }

  // Average-linkage merging: two groups join only when their members are similar on average,
  // so a chain of loosely related stories ("French Open final" → "French Open semi") stays apart.
  let clusters = sorted.map((_, index) => [index]);
  const averageScore = (left: number[], right: number[]) => {
    let sum = 0;
    for (const a of left) for (const b of right) sum += scores[a][b];
    return sum / (left.length * right.length);
  };

  for (;;) {
    let best = { score: minSimilarity, left: -1, right: -1 };
    for (let left = 0; left < clusters.length; left += 1) {
      for (let right = left + 1; right < clusters.length; right += 1) {
        const score = averageScore(clusters[left], clusters[right]);
        if (score >= best.score) best = { score, left, right };
      }
    }
    if (best.left === -1) break;

    const merged = [...clusters[best.left], ...clusters[best.right]].sort((a, b) => a - b);
    clusters = clusters.filter((_, index) => index !== best.left && index !== best.right);
    clusters.push(merged);
  }

  // The same headline published twice by one outlet is shown once.
  const groups = clusters.map((members) => {
    const seen = new Set<string>();
    return members
      .map((index) => sorted[index])
      .filter((item) => {
        const key = `${item.sourceId}|${item.title.trim().toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  });

  return groups.map((group) => {
    const lead = pickLead(group, preferredSource);
    return {
      id: lead.id,
      lead,
      related: group.filter((item) => item !== lead),
      sourceCount: new Set(group.map((item) => item.sourceId)).size,
      latest: group[0].pubDate,
    };
  });
};

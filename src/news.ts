import { clusterStories, type Story } from "./cluster";
import { interleave } from "./mix";
import type { NewsPayload, NewsSourceId } from "./types";

export interface NewsState {
  payload: NewsPayload | null;
  /** A newer payload found by polling, held back until the reader asks for it. */
  pendingPayload: NewsPayload | null;
  selectedSource: NewsSourceId | "all";
  query: string;
  isLoading: boolean;
  error: string | null;
}

export const state: NewsState = {
  payload: null,
  pendingPayload: null,
  selectedSource: "all",
  query: "",
  isLoading: true,
  error: null,
};

const fetchPayload = async (): Promise<NewsPayload> => {
  const response = await fetch("./news.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return (await response.json()) as NewsPayload;
};

export const loadNews = async (): Promise<void> => {
  state.isLoading = true;
  state.error = null;

  try {
    state.payload = await fetchPayload();
    state.pendingPayload = null;
  } catch (error) {
    state.error = error instanceof Error ? error.message : "Unknown error";
  } finally {
    state.isLoading = false;
  }
};

/** Ids in `next` that are not in `current`. */
export const newItemIds = (current: NewsPayload | null, next: NewsPayload) => {
  const known = new Set(current?.items.map((item) => item.id) ?? []);
  return next.items.filter((item) => !known.has(item.id)).map((item) => item.id);
};

/**
 * Looks for a fresher news.json without disturbing what is on screen.
 * Returns how many unseen stories it holds (0 when nothing changed).
 */
export const checkForUpdates = async (): Promise<number> => {
  try {
    const next = await fetchPayload();
    if (!state.payload) {
      state.payload = next;
      return 0;
    }
    if (next.generatedAt === state.payload.generatedAt) return 0;

    const count = newItemIds(state.payload, next).length;
    if (count > 0) state.pendingPayload = next;
    else state.payload = next;
    return count;
  } catch {
    return 0;
  }
};

export const applyPendingPayload = () => {
  if (!state.pendingPayload) return;
  state.payload = state.pendingPayload;
  state.pendingPayload = null;
};

export const filterItems = (
  items: NewsPayload["items"],
  selectedSource: NewsState["selectedSource"],
  rawQuery: string,
) => {
  const query = rawQuery.trim().toLocaleLowerCase();

  return items.filter((item) => {
    const matchesSource = selectedSource === "all" || item.sourceId === selectedSource;
    const haystack = `${item.title} ${item.summary}`.toLocaleLowerCase();
    const matchesQuery = query.length === 0 || haystack.includes(query);
    return matchesSource && matchesQuery;
  });
};

let clusterCache: { payload: NewsPayload; source: NewsState["selectedSource"]; stories: Story[] } | null = null;

/** Every story in the payload, with coverage from different outlets grouped together. */
export const allStories = (): Story[] => {
  const payload = state.payload;
  if (!payload) return [];
  if (clusterCache?.payload === payload && clusterCache.source === state.selectedSource) return clusterCache.stories;

  const preferred = state.selectedSource === "all" ? undefined : state.selectedSource;
  const stories = clusterStories(payload.items, preferred);
  clusterCache = { payload, source: state.selectedSource, stories };
  return stories;
};

const storyItems = (story: Story) => [story.lead, ...story.related];

export const filterStories = (
  stories: Story[],
  selectedSource: NewsState["selectedSource"],
  rawQuery: string,
): Story[] => stories.filter((story) => filterItems(storyItems(story), selectedSource, rawQuery).length > 0);

/** The visible stories, newest first, and mixed across outlets when showing everything. */
export const visibleStories = (): Story[] => {
  const stories = filterStories(allStories(), state.selectedSource, state.query).sort(
    (a, b) => new Date(b.latest).getTime() - new Date(a.latest).getTime(),
  );
  const isBrowsingAll = state.selectedSource === "all" && state.query.trim() === "";
  return isBrowsingAll ? interleave(stories, (story) => story.lead.sourceId) : stories;
};

const headlineWindowMs = 12 * 3_600_000;

/**
 * Splits stories into a lead, a few secondary headlines and the rest. Within the last 12 hours,
 * stories covered by the most outlets win; a lead with a picture is preferred.
 */
export const pickHeadlines = (stories: Story[], secondaryCount: number) => {
  if (stories.length === 0) return { lead: undefined, secondary: [], rest: [] };

  const newest = Math.max(...stories.map((story) => new Date(story.latest).getTime()));
  const ranked = stories
    .map((story, position) => ({ story, position }))
    .filter(({ story }) => newest - new Date(story.latest).getTime() <= headlineWindowMs)
    .sort(
      (a, b) =>
        b.story.sourceCount - a.story.sourceCount ||
        b.story.related.length - a.story.related.length ||
        a.position - b.position,
    )
    .map(({ story }) => story);

  const lead = ranked.find((story) => story.lead.imageUrl) ?? ranked[0] ?? stories[0];
  const secondary = ranked.filter((story) => story !== lead).slice(0, secondaryCount);
  const taken = new Set([lead, ...secondary]);
  return { lead, secondary, rest: stories.filter((story) => !taken.has(story)) };
};

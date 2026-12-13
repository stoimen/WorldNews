import { mixFeed } from "./mix";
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

/** The visible feed: filtered, and mixed across sources when showing everything. */
export const filteredItems = () => {
  const items = filterItems(state.payload?.items ?? [], state.selectedSource, state.query);
  return state.selectedSource === "all" ? mixFeed(items) : items;
};

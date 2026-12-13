import "@fontsource-variable/inter";
import "@fontsource-variable/newsreader";
import "./styles.css";
import { byNewest } from "./mix";
import { applyPendingPayload, checkForUpdates, filteredItems, loadNews, state } from "./news";
import {
  escapeHtml,
  fallbackArt,
  relativeTime,
  renderCard,
  renderLatestItem,
  renderLead,
  renderSecondary,
  renderSkeleton,
} from "./render";
import { currentTheme, initTheme, toggleTheme } from "./theme";
import type { NewsItem, NewsSource } from "./types";

const pollIntervalMs = 3 * 60_000;
const tickIntervalMs = 60_000;
const batchSize = 18;
const secondaryCount = 3;
const latestCount = 12;

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("App root not found");
}

initTheme();

const todayLabel = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

app.innerHTML = `<header class="masthead">
  <div class="masthead-inner">
    <div class="brand">
      <h1>World News</h1>
      <p class="dateline"><span>${escapeHtml(todayLabel)}</span><span class="live" id="updated" hidden></span></p>
    </div>
    <div class="search-wrap">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input id="search" type="search" placeholder="Search stories" aria-label="Search stories" />
      <kbd aria-hidden="true">/</kbd>
    </div>
    <div class="actions">
      <button class="icon-button" id="theme" type="button" aria-label="Toggle dark mode">
        <svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        <svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" /></svg>
      </button>
      <button class="icon-button" id="refresh" type="button" aria-label="Refresh news">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
      </button>
    </div>
  </div>
  <nav class="source-row" id="sources" aria-label="Sources"></nav>
</header>

<button class="new-pill" id="new-pill" type="button" hidden></button>

<main>
  <div id="feed-errors"></div>
  <div class="layout" id="content" aria-live="polite"></div>
</main>`;

const $ = <T extends Element>(selector: string) => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`App element not found: ${selector}`);
  return element;
};

const searchInput = $<HTMLInputElement>("#search");
const sourceRow = $<HTMLElement>("#sources");
const feedErrors = $<HTMLDivElement>("#feed-errors");
const updated = $<HTMLSpanElement>("#updated");
const content = $<HTMLDivElement>("#content");
const refreshButton = $<HTMLButtonElement>("#refresh");
const themeButton = $<HTMLButtonElement>("#theme");
const newPill = $<HTMLButtonElement>("#new-pill");

const sourceById = (sourceId: string) => state.payload?.sources.find((source) => source.id === sourceId);

/* ---------- controls ---------- */

const renderSourceButton = (source: NewsSource | null, count: number) => {
  const id = source?.id ?? "all";
  const isSelected = state.selectedSource === id;
  const label = source?.shortName ?? "Top stories";
  const color = source?.color ?? "var(--ink)";

  return `<button class="chip${isSelected ? " selected" : ""}" data-source="${id}" aria-pressed="${isSelected}" style="--source-color: ${color}">
    ${source ? `<i aria-hidden="true"></i>` : ""}${escapeHtml(label)}<span class="count">${count}</span>
  </button>`;
};

const renderFeedErrors = () => {
  const errors = state.payload?.errors ?? [];
  if (errors.length === 0) return "";

  const names = errors.map((error) => sourceById(error.sourceId)?.shortName ?? error.sourceId).join(", ");
  return `<div class="feed-alert" role="status">Some sources could not refresh: ${escapeHtml(names)}.</div>`;
};

const renderUpdated = () => {
  const generatedAt = state.payload?.generatedAt;
  updated.hidden = !generatedAt;
  if (!generatedAt) return;
  const when = relativeTime(generatedAt);
  updated.textContent = /ago|now/i.test(when) ? `Updated ${when.toLowerCase()}` : `Updated ${when}`;
};

const renderControls = () => {
  const items = state.payload?.items ?? [];
  const countFor = (id: string) => items.filter((item) => item.sourceId === id).length;

  sourceRow.innerHTML = `${renderSourceButton(null, items.length)}${(state.payload?.sources ?? [])
    .map((source) => renderSourceButton(source, countFor(source.id)))
    .join("")}`;
  feedErrors.innerHTML = renderFeedErrors();
  renderUpdated();
};

/* ---------- content ---------- */

let feedQueue: NewsItem[] = [];
let renderedCount = 0;
let observer: IntersectionObserver | null = null;

const stateView = (icon: string, title: string, text: string) => `<div class="state-view">
  <div class="state-icon">${icon}</div>
  <h2>${escapeHtml(title)}</h2>
  <p>${escapeHtml(text)}</p>
</div>`;

const appendBatch = () => {
  const grid = content.querySelector<HTMLDivElement>(".grid");
  if (!grid) return;

  const next = feedQueue.slice(renderedCount, renderedCount + batchSize);
  grid.insertAdjacentHTML(
    "beforeend",
    next.map((item, offset) => renderCard(item, renderedCount + offset, sourceById)).join(""),
  );
  renderedCount += next.length;

  const sentinel = content.querySelector<HTMLDivElement>(".sentinel");
  if (sentinel && renderedCount >= feedQueue.length) {
    observer?.disconnect();
    sentinel.remove();
  }
};

const watchSentinel = () => {
  observer?.disconnect();
  const sentinel = content.querySelector<HTMLDivElement>(".sentinel");
  if (!sentinel) return;

  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) appendBatch();
    },
    { rootMargin: "800px 0px" },
  );
  observer.observe(sentinel);
};

const renderContent = () => {
  observer?.disconnect();

  if (state.isLoading && !state.payload) {
    content.innerHTML = renderSkeleton();
    return;
  }

  if (state.error || !state.payload) {
    content.innerHTML = stateView("!", "Could not load news", "Check your connection and try again.");
    return;
  }

  const items = filteredItems();
  if (items.length === 0) {
    content.innerHTML = stateView("?", "No results", "Try a different search or source.");
    return;
  }

  const isSearching = state.query.trim().length > 0;
  const leadIndex = isSearching
    ? -1
    : Math.max(
        0,
        items.findIndex((item) => item.imageUrl),
      );
  const lead = leadIndex >= 0 ? items[leadIndex] : undefined;
  const rest = items.filter((_, index) => index !== leadIndex);
  const secondary = lead ? rest.slice(0, secondaryCount) : [];
  feedQueue = lead ? rest.slice(secondaryCount) : rest;
  renderedCount = 0;

  const latest = [...(state.payload.items ?? [])]
    .filter((item) => state.selectedSource === "all" || item.sourceId === state.selectedSource)
    .sort(byNewest)
    .slice(0, latestCount);

  const hero = lead
    ? `<section class="hero" aria-label="Top stories">
        ${renderLead(lead, sourceById)}
        <div class="hero-side">${secondary.map((item) => renderSecondary(item, sourceById)).join("")}</div>
      </section>`
    : `<p class="result-count">${items.length} ${items.length === 1 ? "story" : "stories"} for “${escapeHtml(state.query.trim())}”</p>`;

  content.innerHTML = `${hero}
    <aside class="latest" aria-label="Latest">
      <h2 class="section-title"><span class="pulse" aria-hidden="true"></span>Latest</h2>
      <ol>${latest.map((item) => renderLatestItem(item, sourceById)).join("")}</ol>
    </aside>
    <section class="feed" aria-label="More stories">
      ${feedQueue.length && lead ? `<h2 class="section-title">More stories</h2>` : ""}
      <div class="grid"></div>
      <div class="sentinel" aria-hidden="true"></div>
    </section>`;

  appendBatch();
  watchSentinel();
};

const render = () => {
  renderControls();
  renderContent();
};

/* ---------- live updates ---------- */

const showNewPill = (count: number) => {
  newPill.hidden = count === 0;
  newPill.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>${count} new ${count === 1 ? "story" : "stories"}`;
};

const poll = async () => {
  const count = await checkForUpdates();
  if (count > 0) showNewPill(count);
  else renderUpdated();
};

const tick = () => {
  const now = Date.now();
  content.querySelectorAll<HTMLTimeElement>("time[data-ts]").forEach((time) => {
    time.textContent = relativeTime(time.dataset.ts ?? "", now);
  });
  renderUpdated();
};

/* ---------- events ---------- */

sourceRow.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("[data-source]");
  if (!button) return;

  state.selectedSource = button.dataset.source as typeof state.selectedSource;
  render();
  button.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  window.scrollTo({ top: 0, behavior: "smooth" });
});

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  renderContent();
});

document.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  const typing = target.matches("input, textarea, [contenteditable]");
  if (event.key === "/" && !typing) {
    event.preventDefault();
    searchInput.focus();
  } else if (event.key === "Escape" && target === searchInput) {
    searchInput.value = "";
    state.query = "";
    searchInput.blur();
    renderContent();
  }
});

refreshButton.addEventListener("click", async () => {
  refreshButton.classList.add("spinning");
  await loadNews();
  showNewPill(0);
  render();
  refreshButton.classList.remove("spinning");
});

newPill.addEventListener("click", () => {
  applyPendingPayload();
  showNewPill(0);
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

themeButton.addEventListener("click", () => {
  toggleTheme();
  themeButton.setAttribute("aria-pressed", String(currentTheme() === "dark"));
});

// Broken remote images fall back to the source's colour art.
content.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    img.outerHTML = fallbackArt(img.dataset.label ?? "", img.dataset.color ?? "#475569");
  },
  true,
);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    tick();
    void poll();
  }
});

render();
void loadNews().then(render);
window.setInterval(() => void poll(), pollIntervalMs);
window.setInterval(tick, tickIntervalMs);

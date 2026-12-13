import type { NewsItem, NewsSource } from "./types";
import { isSafeHttpUrl } from "./url";

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const relativeTime = (isoDate: string, now = Date.now()) => {
  const diff = now - new Date(isoDate).getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;

  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(isoDate));
};

const freshWindowMs = 60 * 60_000;

export const isFresh = (isoDate: string, now = Date.now()) => {
  const diff = now - new Date(isoDate).getTime();
  return diff >= 0 && diff < freshWindowMs;
};

const fallbackColor = "#475569";

export type SourceLookup = (sourceId: string) => NewsSource | undefined;

const sourceInfo = (item: NewsItem, lookup: SourceLookup) => {
  const source = lookup(item.sourceId);
  return {
    color: source?.color ?? fallbackColor,
    label: source?.shortName ?? item.sourceId,
    name: source?.name ?? item.sourceId,
  };
};

const timeTag = (isoDate: string) =>
  `<time datetime="${escapeHtml(isoDate)}" data-ts="${escapeHtml(isoDate)}">${relativeTime(isoDate)}</time>`;

const freshTag = (item: NewsItem) => (isFresh(item.pubDate) ? `<span class="fresh">New</span>` : "");

const meta = (item: NewsItem, lookup: SourceLookup) => {
  const { color, label } = sourceInfo(item, lookup);
  return `<div class="meta">
    <span class="source" style="--source-color: ${color}"><i aria-hidden="true"></i>${escapeHtml(label)}</span>
    <span class="dot" aria-hidden="true">·</span>
    ${timeTag(item.pubDate)}
    ${freshTag(item)}
  </div>`;
};

export const fallbackArt = (label: string, color: string) =>
  `<div class="fallback-art" style="--source-color: ${color}" aria-hidden="true"><span>${escapeHtml(label)}</span></div>`;

const media = (item: NewsItem, lookup: SourceLookup, eager = false) => {
  const { color, label } = sourceInfo(item, lookup);
  if (item.imageUrl && isSafeHttpUrl(item.imageUrl)) {
    return `<div class="media"><img src="${escapeHtml(item.imageUrl)}" alt="" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} referrerpolicy="no-referrer" data-label="${escapeHtml(label)}" data-color="${color}" /></div>`;
  }
  return `<div class="media">${fallbackArt(label, color)}</div>`;
};

const linkWrap = (item: NewsItem, className: string, inner: string, color: string) => {
  const style = `style="--source-color: ${color}"`;
  if (!isSafeHttpUrl(item.link)) return `<article class="${className}" ${style}>${inner}</article>`;
  return `<article class="${className}" ${style}><a href="${escapeHtml(item.link)}" target="_blank" rel="noreferrer">${inner}</a></article>`;
};

const summary = (item: NewsItem) => (item.summary ? `<p class="summary">${escapeHtml(item.summary)}</p>` : "");

export const renderLead = (item: NewsItem, lookup: SourceLookup) => {
  const { color } = sourceInfo(item, lookup);
  return linkWrap(
    item,
    "story lead",
    `${media(item, lookup, true)}
    <div class="lead-copy">
      ${meta(item, lookup)}
      <h2>${escapeHtml(item.title)}</h2>
      ${summary(item)}
    </div>`,
    color,
  );
};

export const renderSecondary = (item: NewsItem, lookup: SourceLookup) => {
  const { color } = sourceInfo(item, lookup);
  return linkWrap(
    item,
    "story secondary",
    `${media(item, lookup)}
    <div class="copy">
      ${meta(item, lookup)}
      <h3>${escapeHtml(item.title)}</h3>
    </div>`,
    color,
  );
};

type CardVariant = "feature" | "standard" | "text";

/** A repeating rhythm so the grid does not read as a table. */
export const variantFor = (item: NewsItem, index: number): CardVariant => {
  const hasImage = Boolean(item.imageUrl && isSafeHttpUrl(item.imageUrl));
  if (!hasImage) return "text";
  if (index % 7 === 0) return "feature";
  if (index % 7 === 4) return "text";
  return "standard";
};

export const renderCard = (item: NewsItem, index: number, lookup: SourceLookup) => {
  const { color } = sourceInfo(item, lookup);
  const variant = variantFor(item, index);
  const body =
    variant === "text"
      ? `<div class="copy">
          ${meta(item, lookup)}
          <h3>${escapeHtml(item.title)}</h3>
          ${summary(item)}
        </div>`
      : `${media(item, lookup)}
        <div class="copy">
          ${meta(item, lookup)}
          <h3>${escapeHtml(item.title)}</h3>
          ${summary(item)}
        </div>`;

  return linkWrap(item, `story card ${variant}`, body, color);
};

export const renderLatestItem = (item: NewsItem, lookup: SourceLookup) => {
  const { color, label } = sourceInfo(item, lookup);
  const inner = `<div class="latest-meta">
      <span class="source" style="--source-color: ${color}"><i aria-hidden="true"></i>${escapeHtml(label)}</span>
      ${timeTag(item.pubDate)}
    </div>
    <h4>${escapeHtml(item.title)}</h4>`;

  return `<li style="--source-color: ${color}">${
    isSafeHttpUrl(item.link)
      ? `<a href="${escapeHtml(item.link)}" target="_blank" rel="noreferrer">${inner}</a>`
      : inner
  }</li>`;
};

export const renderSkeleton = () => `<div class="skeleton" aria-hidden="true">
  <div class="sk-lead shimmer"></div>
  <div class="sk-side">
    <div class="shimmer"></div><div class="shimmer"></div><div class="shimmer"></div>
  </div>
  <div class="sk-grid">
    ${Array.from({ length: 6 }, () => `<div class="shimmer"></div>`).join("")}
  </div>
</div>`;

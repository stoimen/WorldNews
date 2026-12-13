import type { Story } from "./cluster";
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

const storyLink = (item: NewsItem, inner: string) =>
  isSafeHttpUrl(item.link)
    ? `<a class="story-link" href="${escapeHtml(item.link)}" target="_blank" rel="noreferrer">${inner}</a>`
    : inner;

const article = (className: string, color: string, inner: string) =>
  `<article class="${className}" style="--source-color: ${color}">${inner}</article>`;

const summary = (item: NewsItem) => (item.summary ? `<p class="summary">${escapeHtml(item.summary)}</p>` : "");

/** Distinct outlets of a story other than the lead's, in order of appearance. */
const otherOutlets = (story: Story, lookup: SourceLookup) => {
  const seen = new Set([story.lead.sourceId]);
  return story.related
    .filter((item) => !seen.has(item.sourceId) && seen.add(item.sourceId))
    .map((item) => sourceInfo(item, lookup));
};

const dotStack = (colors: string[]) =>
  `<span class="stack" aria-hidden="true">${colors.map((color) => `<i style="--source-color: ${color}"></i>`).join("")}</span>`;

/** "3 sources" badge shown in the meta line of grouped stories. */
const coverageBadge = (story: Story, lookup: SourceLookup) => {
  if (story.sourceCount < 2) return "";
  const colors = [sourceInfo(story.lead, lookup).color, ...otherOutlets(story, lookup).map((info) => info.color)];
  return `<span class="coverage-badge" title="Covered by ${story.sourceCount} outlets">${dotStack(colors.slice(0, 4))}${story.sourceCount} sources</span>`;
};

const storyMeta = (story: Story, lookup: SourceLookup) =>
  meta(story.lead, lookup).replace(/<\/div>$/, `${coverageBadge(story, lookup)}</div>`);

const relatedLimit = 3;

/** Links to the same story at other outlets (and follow-ups at the same one). */
const relatedList = (story: Story, lookup: SourceLookup, limit = relatedLimit) => {
  if (story.related.length === 0) return "";

  const shown = story.related.slice(0, limit);
  const more = story.related.length - shown.length;
  const links = shown
    .map((item) => {
      const { color, label } = sourceInfo(item, lookup);
      const body = `<span class="source" style="--source-color: ${color}"><i aria-hidden="true"></i>${escapeHtml(label)}</span><span class="related-title">${escapeHtml(item.title)}</span>`;
      return `<li>${
        isSafeHttpUrl(item.link)
          ? `<a href="${escapeHtml(item.link)}" target="_blank" rel="noreferrer">${body}</a>`
          : `<span>${body}</span>`
      }</li>`;
    })
    .join("");

  return `<div class="related">
    <p class="related-label">${story.sourceCount > 1 ? "Also covered by" : "More on this"}</p>
    <ul>${links}</ul>
    ${more > 0 ? `<p class="related-more">+${more} more</p>` : ""}
  </div>`;
};

export const renderLead = (story: Story, lookup: SourceLookup) => {
  const item = story.lead;
  const { color } = sourceInfo(item, lookup);
  return article(
    "story lead",
    color,
    `${media(item, lookup, true)}
    <div class="lead-copy">
      ${storyMeta(story, lookup)}
      <h2>${storyLink(item, escapeHtml(item.title))}</h2>
      ${summary(item)}
      ${relatedList(story, lookup)}
    </div>`,
  );
};

export const renderSecondary = (story: Story, lookup: SourceLookup) => {
  const item = story.lead;
  const { color } = sourceInfo(item, lookup);
  return article(
    "story secondary",
    color,
    `${media(item, lookup)}
    <div class="copy">
      ${meta(item, lookup)}
      <h3>${storyLink(item, escapeHtml(item.title))}</h3>
      ${story.sourceCount > 1 ? `<div class="secondary-coverage">${coverageBadge(story, lookup)}</div>` : ""}
    </div>`,
  );
};

type CardVariant = "feature" | "standard" | "text";

/** A repeating rhythm so the grid does not read as a table; widely covered stories get room. */
export const variantFor = (story: Story, index: number): CardVariant => {
  const item = story.lead;
  const hasImage = Boolean(item.imageUrl && isSafeHttpUrl(item.imageUrl));
  if (!hasImage) return "text";
  if (story.sourceCount >= 3 || index % 7 === 0) return "feature";
  if (index % 7 === 4) return "text";
  return "standard";
};

export const renderCard = (story: Story, index: number, lookup: SourceLookup) => {
  const item = story.lead;
  const { color } = sourceInfo(item, lookup);
  const variant = variantFor(story, index);
  const copy = `<div class="copy">
      ${storyMeta(story, lookup)}
      <h3>${storyLink(item, escapeHtml(item.title))}</h3>
      ${summary(item)}
      ${relatedList(story, lookup, variant === "feature" ? relatedLimit : 2)}
    </div>`;

  return article(
    `story card ${variant}${story.related.length ? " grouped" : ""}`,
    color,
    variant === "text" ? copy : `${media(item, lookup)}${copy}`,
  );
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

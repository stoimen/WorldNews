import { describe, expect, it } from "vitest";
import { balanceSources, mixFeed } from "../src/mix";
import type { NewsItem, NewsSourceId } from "../src/types";

const item = (id: string, sourceId: NewsSourceId, minutesAgo: number): NewsItem => ({
  id,
  title: id,
  summary: "",
  link: `https://example.com/${id}`,
  pubDate: new Date(Date.UTC(2026, 11, 13, 12) - minutesAgo * 60_000).toISOString(),
  sourceId,
});

describe("balanceSources", () => {
  it("caps each source and keeps the newest", () => {
    const items = [
      item("d1", "deutschlandfunk", 1),
      item("d2", "deutschlandfunk", 2),
      item("d3", "deutschlandfunk", 3),
      item("b1", "bbc", 300),
    ];

    expect(balanceSources(items, 2, 10).map((entry) => entry.id)).toEqual(["d1", "d2", "b1"]);
  });

  it("limits the total", () => {
    const items = [item("a", "bbc", 1), item("b", "guardian", 2), item("c", "rtve", 3)];
    expect(balanceSources(items, 5, 2).map((entry) => entry.id)).toEqual(["a", "b"]);
  });
});

describe("mixFeed", () => {
  it("never puts two stories from the same source next to each other while others remain", () => {
    const items = [
      item("r1", "rtve", 1),
      item("r2", "rtve", 2),
      item("r3", "rtve", 3),
      item("g1", "guardian", 10),
      item("b1", "bbc", 20),
    ];

    expect(mixFeed(items).map((entry) => entry.id)).toEqual(["r1", "g1", "r2", "b1", "r3"]);
  });

  it("appends the leftovers of the last source in order", () => {
    const items = [item("r1", "rtve", 1), item("r2", "rtve", 2), item("g1", "guardian", 3)];
    expect(mixFeed(items).map((entry) => entry.id)).toEqual(["r1", "g1", "r2"]);
  });

  it("keeps newest-first when sources already alternate", () => {
    const items = [item("g1", "guardian", 3), item("b1", "bbc", 1), item("r1", "rtve", 2)];
    expect(mixFeed(items).map((entry) => entry.id)).toEqual(["b1", "r1", "g1"]);
  });
});

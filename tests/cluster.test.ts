import { describe, expect, it } from "vitest";
import { clusterStories, stems } from "../src/cluster";
import type { Story } from "../src/cluster";
import { pickHeadlines } from "../src/news";
import type { NewsItem, NewsSourceId } from "../src/types";

const base = Date.UTC(2026, 11, 13, 12);

const item = (
  id: string,
  sourceId: NewsSourceId,
  title: string,
  summary = "",
  hoursAgo = 0,
  imageUrl?: string,
): NewsItem => ({
  id,
  title,
  summary,
  link: `https://example.com/${id}`,
  pubDate: new Date(base - hoursAgo * 3_600_000).toISOString(),
  sourceId,
  imageUrl,
});

// Unrelated filler so that document frequencies resemble a real feed.
const filler = [
  item("f1", "bbc", "Floods sweep through southern Brazil villages"),
  item("f2", "guardian", "Central bank holds interest rates steady"),
  item("f3", "tagesschau", "Bahnstreik legt Fernverkehr lahm"),
  item("f4", "france24", "Grève des contrôleurs aériens en France"),
  item("f5", "rtve", "Incendio forestal obliga a evacuar pueblos en Valencia"),
  item("f6", "deutschlandfunk", "Bundestag debattiert über Haushalt"),
  item("f7", "bbc", "Tech giant unveils new smartphone lineup"),
  item("f8", "guardian", "Heatwave warning issued across Spain and Portugal"),
];

const groupOf = (stories: Story[], id: string) => {
  const story = stories.find((entry) => [entry.lead, ...entry.related].some((member) => member.id === id));
  return story ? [story.lead, ...story.related].map((member) => member.id).sort() : [];
};

describe("stems", () => {
  it("normalises accents and shortens words to a shared stem across languages", () => {
    expect(stems("Libanesische Soldaten")).toEqual(["liban", "solda"]);
    expect(stems("Le Liban annonce")).toEqual(["liban", "annon"]);
  });
});

describe("clusterStories", () => {
  it("groups the same event reported by different outlets and languages", () => {
    const stories = clusterStories([
      ...filler,
      item("a", "deutschlandfunk", "Ebola-Patient aus Berliner Charité entlassen"),
      item("b", "tagesschau", "Ebola-Patient nach zwei Wochen aus Charité Berlin entlassen"),
      item("c", "tagesspiegel", "Ukraine attackiert St. Petersburg mit Kampfdrohnen"),
      item("d", "bbc", "Ukrainian drones target St Petersburg in attack Russia calls unprecedented"),
    ]);

    expect(groupOf(stories, "a")).toEqual(["a", "b"]);
    expect(groupOf(stories, "c")).toEqual(["c", "d"]);
    expect(stories.find((story) => story.lead.id === "a" || story.lead.id === "b")?.sourceCount).toBe(2);
  });

  it("keeps unrelated stories apart", () => {
    const stories = clusterStories(filler);
    expect(stories).toHaveLength(filler.length);
    expect(stories.every((story) => story.related.length === 0)).toBe(true);
  });

  it("does not group stories published days apart", () => {
    const stories = clusterStories([
      ...filler,
      item("a", "bbc", "Ebola patient discharged from Charité hospital in Berlin", "", 0),
      item("b", "guardian", "Ebola patient discharged from Charité hospital in Berlin", "", 80),
    ]);
    expect(groupOf(stories, "a")).toEqual(["a"]);
  });

  it("prefers an item with an image, then the selected source, as the lead", () => {
    const pair = [
      item("a", "deutschlandfunk", "Ebola-Patient aus Berliner Charité entlassen"),
      item("b", "tagesschau", "Ebola-Patient aus Charité Berlin entlassen", "", 1, "https://example.com/b.jpg"),
    ];
    expect(clusterStories([...filler, ...pair]).find((story) => story.related.length)?.lead.id).toBe("b");
    expect(clusterStories([...filler, ...pair], "deutschlandfunk").find((story) => story.related.length)?.lead.id).toBe(
      "a",
    );
  });
});

describe("pickHeadlines", () => {
  const story = (id: string, sourceCount: number, hoursAgo = 0, image = true): Story => {
    const lead = item(id, "bbc", id, "", hoursAgo, image ? "https://example.com/i.jpg" : undefined);
    return {
      id,
      lead,
      related: Array.from({ length: sourceCount - 1 }, (_, index) => item(`${id}-${index}`, "dw", id)),
      sourceCount,
      latest: lead.pubDate,
    };
  };

  it("leads with the most widely covered recent story", () => {
    const stories = [story("a", 1), story("b", 3), story("c", 2), story("d", 1)];
    const { lead, secondary, rest } = pickHeadlines(stories, 2);
    expect(lead?.id).toBe("b");
    expect(secondary.map((entry) => entry.id)).toEqual(["c", "a"]);
    expect(rest.map((entry) => entry.id)).toEqual(["d"]);
  });

  it("ignores old stories when choosing headlines and prefers a lead with a picture", () => {
    const stories = [story("new", 1), story("old", 5, 30), story("noimage", 2, 0, false)];
    const { lead, secondary } = pickHeadlines(stories, 1);
    expect(lead?.id).toBe("new");
    expect(secondary.map((entry) => entry.id)).toEqual(["noimage"]);
  });
});

describe("duplicates", () => {
  it("shows a headline repeated by the same outlet only once", () => {
    const stories = clusterStories([
      ...filler,
      item("a", "france24", "Roland-Garros : Mirra Andreeva remporte son premier titre"),
      item("b", "france24", "Roland-Garros : Mirra Andreeva remporte son premier titre"),
    ]);
    const story = stories.find((entry) => entry.lead.id === "a" || entry.lead.id === "b");
    expect(story?.related).toEqual([]);
  });
});

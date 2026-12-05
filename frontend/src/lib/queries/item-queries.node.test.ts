import { describe, expect, it } from "vitest";
import type { FeedTag } from "../feed-db";
import type { ListItem } from "../item-db";
import type { ItemRead } from "../item-read-db";
import {
  countUnreadItems,
  filterItemsByTag,
  getItemsWithReadState,
  getUnreadItems,
  sortListItems,
} from "./item-queries";

const makeItem = (overrides: Partial<ListItem> & { id: string }): ListItem => ({
  title: `Item ${overrides.id}`,
  isRead: false,
  feedId: "feed-1",
  ...overrides,
});

describe("item-queries helpers", () => {
  it("sortListItems sorts by publishedAt ascending with createdAt tie-breaker without mutating input", () => {
    const a = makeItem({
      id: "a",
      publishedAt: new Date("2026-03-02T00:00:00Z"),
      createdAt: new Date("2026-03-02T00:00:00Z"),
    });
    const b = makeItem({
      id: "b",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      createdAt: new Date("2026-03-01T02:00:00Z"),
    });
    const c = makeItem({
      id: "c",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      createdAt: new Date("2026-03-01T01:00:00Z"),
    });
    const d = makeItem({
      id: "d",
      publishedAt: undefined,
      createdAt: new Date("2026-03-01T00:00:00Z"),
    });

    const input = [d, a, b, c];
    const sorted = sortListItems(input);

    expect(sorted.map((i) => i.id)).toEqual(["c", "b", "a", "d"]);
    expect(input.map((i) => i.id)).toEqual(["d", "a", "b", "c"]);
  });

  it("filterItemsByTag returns items matching tagId and preserves input when tagId is undefined", () => {
    const items = [
      makeItem({ id: "1", feedId: "f1" }),
      makeItem({ id: "2", feedId: "f2" }),
      makeItem({ id: "3", feedId: "f3" }),
    ];
    const feedTags: FeedTag[] = [
      { id: "f1-t1", feedId: "f1", tagId: "t1" },
      { id: "f3-t1", feedId: "f3", tagId: "t1" },
      { id: "f2-t2", feedId: "f2", tagId: "t2" },
    ];

    expect(filterItemsByTag(items, feedTags, undefined)).toBe(items);
    expect(filterItemsByTag(items, feedTags, "t1").map((i) => i.id)).toEqual([
      "1",
      "3",
    ]);
  });

  it("getUnreadItems and countUnreadItems apply read state overrides without sorting", () => {
    const items = [
      makeItem({ id: "1", isRead: false }),
      makeItem({ id: "2", isRead: true }),
      makeItem({ id: "3", isRead: false }),
    ];
    const reads: ItemRead[] = [
      { id: "1", isRead: true, updatedAt: new Date("2026-03-01T00:00:00Z") },
      { id: "2", isRead: false, updatedAt: new Date("2026-03-01T00:00:00Z") },
    ];

    const unread = getUnreadItems(items, reads);
    expect(unread.map((i) => i.id)).toEqual(["2", "3"]);
    expect(countUnreadItems(items, reads)).toBe(2);
  });

  it("getItemsWithReadState preserves cached object references for unchanged items when preSorted is true", () => {
    const item1 = makeItem({
      id: "1",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
    });
    const item2 = makeItem({
      id: "2",
      publishedAt: new Date("2026-03-02T00:00:00Z"),
    });
    const sorted = sortListItems([item2, item1]);

    const first = getItemsWithReadState(sorted, [], [], { preSorted: true });
    const second = getItemsWithReadState(
      sorted,
      [{ id: "1", isRead: true, updatedAt: new Date("2026-03-03T00:00:00Z") }],
      [],
      { preSorted: true },
    );

    expect(first.map((i) => i.id)).toEqual(["1", "2"]);
    expect(second[0].isRead).toBe(true);
    expect(second[0]).not.toBe(first[0]);
    expect(second[1]).toBe(first[1]);
  });
});

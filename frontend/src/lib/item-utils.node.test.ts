import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import {
  extractHostname,
  formatRelativeDate,
  formatUnreadCount,
  getPublishedSince,
  normalizeCategories,
} from "./item-utils";

describe("item-utils", () => {
  describe("extractHostname", () => {
    it("extracts hostname from a full URL", () => {
      expect(extractHostname("https://www.example.com/path/to/page")).toBe(
        "example.com",
      );
    });

    it("extracts hostname from a URL without path", () => {
      expect(extractHostname("http://subdomain.domain.org")).toBe(
        "subdomain.domain.org",
      );
    });

    it("returns an empty string for invalid URLs", () => {
      expect(extractHostname("not-a-url")).toBe("");
    });

    it("returns an empty string for empty input", () => {
      expect(extractHostname("")).toBe("");
    });

    it("handles URLs with ports", () => {
      expect(extractHostname("http://localhost:3000/api")).toBe("localhost");
    });
  });

  describe("getPublishedSince", () => {
    it("should return undefined for 'all'", () => {
      expect(getPublishedSince("all")).toBeUndefined();
    });

    it("should calculate correct timestamp for presets", () => {
      const mockNow = new Date("2026-01-28T12:00:00Z");
      vi.setSystemTime(mockNow);

      const tests = [
        {
          value: "24h",
          expected: new Date(mockNow.getTime() - 24 * 60 * 60 * 1000),
        },
        {
          value: "7d",
          expected: new Date(mockNow.getTime() - 7 * 24 * 60 * 60 * 1000),
        },
        {
          value: "30d",
          expected: new Date(mockNow.getTime() - 30 * 24 * 60 * 60 * 1000),
        },
        {
          value: "90d",
          expected: new Date(mockNow.getTime() - 90 * 24 * 60 * 60 * 1000),
        },
        {
          value: "365d",
          expected: new Date(mockNow.getTime() - 365 * 24 * 60 * 60 * 1000),
        },
      ] as const;

      for (const { value, expected } of tests) {
        const result = getPublishedSince(value);
        expect(result).toBeDefined();
        expect(result?.seconds).toBe(
          BigInt(Math.floor(expected.getTime() / 1000)),
        );
      }

      vi.useRealTimers();
    });

    it("should match preset offsets", async () => {
      vi.useFakeTimers();
      const presets = [
        { value: "24h", ms: 24 * 60 * 60 * 1000 },
        { value: "7d", ms: 7 * 24 * 60 * 60 * 1000 },
        { value: "30d", ms: 30 * 24 * 60 * 60 * 1000 },
        { value: "90d", ms: 90 * 24 * 60 * 60 * 1000 },
        { value: "365d", ms: 365 * 24 * 60 * 60 * 1000 },
      ] as const;
      try {
        await fc.assert(
          fc.property(
            fc.date({
              min: new Date("2000-01-01T00:00:00Z"),
              max: new Date("2100-01-01T00:00:00Z"),
              noInvalidDate: true,
            }),
            fc.constantFrom(...presets),
            (now, preset) => {
              vi.setSystemTime(now);
              const result = getPublishedSince(preset.value);
              if (!result) return false;
              const expectedSeconds = BigInt(
                Math.floor((now.getTime() - preset.ms) / 1000),
              );
              return result.seconds === expectedSeconds;
            },
          ),
          { numRuns: 100 },
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("formatUnreadCount", () => {
    it("should return exact count for values up to 999", () => {
      expect(formatUnreadCount(0)).toBe("0");
      expect(formatUnreadCount(1)).toBe("1");
      expect(formatUnreadCount(999)).toBe("999");
    });

    it("should return '999+' for values 1000 or more", () => {
      expect(formatUnreadCount(1000)).toBe("999+");
      expect(formatUnreadCount(1001)).toBe("999+");
      expect(formatUnreadCount(10000)).toBe("999+");
    });

    it("should satisfy basic output invariants", async () => {
      await fc.assert(
        fc.property(fc.integer({ min: 0, max: 5000 }), (count) => {
          const result = formatUnreadCount(count);
          if (count < 1000) {
            return result === String(count);
          }
          return result === "999+";
        }),
        { numRuns: 100 },
      );
    });
  });

  describe("normalizeCategories", () => {
    it("returns an empty array for empty or whitespace values", () => {
      expect(normalizeCategories("")).toEqual([]);
      expect(normalizeCategories("   ")).toEqual([]);
    });

    it("parses JSON arrays with mixed types", () => {
      expect(normalizeCategories('["Tech", 42, true]')).toEqual([
        "Tech",
        "42",
        "true",
      ]);
    });

    it("filters out nullish and empty values from JSON arrays", () => {
      expect(normalizeCategories('["Tech", null, "", "  "]')).toEqual(["Tech"]);
    });

    it("falls back to CSV parsing when JSON is malformed", () => {
      expect(normalizeCategories('["Tech","SolidJS"')).toEqual([
        "Tech",
        "SolidJS",
      ]);
    });

    it("strips surrounding quotes in CSV values", () => {
      expect(normalizeCategories('"Tech", "SolidJS"')).toEqual([
        "Tech",
        "SolidJS",
      ]);
    });

    it("preserves special characters", () => {
      expect(normalizeCategories('["C++","Foo/Bar","R&D"]')).toEqual([
        "C++",
        "Foo/Bar",
        "R&D",
      ]);
    });

    it("splits comma-separated values inside JSON array elements", () => {
      expect(normalizeCategories('["マンガ,漫画,コミック"]')).toEqual([
        "マンガ",
        "漫画",
        "コミック",
      ]);
    });

    it("matches snapshot for complex categories", () => {
      const complexInputs = [
        '["Tech", "SolidJS", "Vitest"]',
        "Science, Space, NASA",
        '"Quote 1", "Quote 2"',
        '["Array", "Mixed, CSV"]',
        "[Malformed JSON",
        "",
        "   ",
      ];
      expect(complexInputs.map(normalizeCategories)).toMatchSnapshot();
    });

    it("should return trimmed, non-empty values", async () => {
      const jsonArray = fc.array(
        fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)),
      );
      const csvArray = fc.array(fc.string());
      await fc.assert(
        fc.property(
          fc.oneof(
            fc.string(),
            jsonArray.map((values) => JSON.stringify(values)),
            csvArray.map((values) => values.join(",")),
          ),
          (input) => {
            const result = normalizeCategories(input);
            return result.every(
              (value) => value.length > 0 && value === value.trim(),
            );
          },
        ),
        { numRuns: 100 },
      );
    });

    it("should return empty array for blank input", async () => {
      await fc.assert(
        fc.property(fc.string(), (value) => {
          if (value.trim().length !== 0) return true;
          return normalizeCategories(value).length === 0;
        }),
        { numRuns: 100 },
      );
    });
  });

  describe("formatRelativeDate", () => {
    it("should format relative dates correctly", () => {
      const mockNow = new Date("2026-02-15T12:00:00Z");
      vi.setSystemTime(mockNow);

      const tests = [
        {
          input: "2026-02-15T12:00:05Z",
          expected: /in 5 seconds|5秒後/,
        },
        {
          input: "2026-02-15T12:05:00Z",
          expected: /in 5 minutes|5分後/,
        },
        {
          input: "2026-02-15T14:00:00Z",
          expected: /in 2 hours|2時間後/,
        },
        {
          input: "2026-02-17T12:00:00Z",
          expected: /in 2 days|2日後/,
        },
        {
          input: "2026-02-15T11:59:55Z",
          expected: /5 seconds ago|5秒前/,
        },
        {
          input: "2026-02-15T11:55:00Z",
          expected: /5 minutes ago|5分前/,
        },
        {
          input: "2026-02-15T10:00:00Z",
          expected: /2 hours ago|2時間前/,
        },
        {
          input: "2026-02-13T12:00:00Z",
          expected: /2 days ago|2日前/,
        },
      ];

      for (const { input, expected } of tests) {
        expect(formatRelativeDate(input)).toMatch(expected);
      }

      vi.useRealTimers();
    });
  });
});

import { describe, it, expect } from "vitest";
import { isStopWord, tokenize } from "../../domain/tokenize.js";

describe("tokenize", () => {
  it("lowercases and splits on punctuation and whitespace", () => {
    expect(tokenize("Rock, Jazz! Live")).toEqual(["rock", "jazz", "live"]);
  });

  it("keeps Cyrillic words as single tokens", () => {
    expect(tokenize("Концерт у Києві")).toEqual(["концерт", "києві"]);
  });

  it("drops Ukrainian stop-words", () => {
    expect(tokenize("музика і театр та кіно на сцені")).toEqual([
      "музика",
      "театр",
      "кіно",
      "сцені",
    ]);
    expect(isStopWord("і")).toBe(true);
    expect(isStopWord("ТА")).toBe(true);
    expect(isStopWord("музика")).toBe(false);
  });

  it("dedupes tokens preserving first-seen order", () => {
    expect(tokenize("джаз рок джаз поп рок")).toEqual(["джаз", "рок", "поп"]);
  });

  it("splits alphanumeric mixes on non-alphanumeric boundaries", () => {
    expect(tokenize("open-air 2026")).toEqual(["open", "air", "2026"]);
  });

  it("returns an empty array for empty or stop-word-only input", () => {
    expect(tokenize("")).toEqual([]);
    expect(tokenize("і та в на")).toEqual([]);
  });
});

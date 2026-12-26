import { readFileSync } from "node:fs";
import { loadReferenceIndex } from "@tilawa/core";
import type { ReferenceAssetV6 } from "@tilawa/core";
import { quran } from "../../quran/data";
import { lastWord, phonemesPerWord } from "../reference";

const asset = JSON.parse(readFileSync(require.resolve("@tilawa/core/assets/ref-v6-45.json"), "utf8")) as ReferenceAssetV6;
const { words, phonemes } = loadReferenceIndex(asset);
const lengths = phonemesPerWord(asset);

test("the phonemes per word are the SDK's own, for every word", () => {
  expect(lengths).toHaveLength(quran.wordCount);
  expect(words.findIndex((w, g) => w.end - w.start !== lengths[g])).toBe(-1);
});

test("a skip ends at the last word of the phonemes expected, and without them at its first word", () => {
  const expected = (from: number, to: number) => phonemes.slice(words[from].start, words[to].end);
  // Al-Baqarah 3 whole, then three words from its middle, then on into āyah 5.
  const { g0, words: ayah } = quran.ayahAt(2, 3)!;
  const end = g0 + ayah.length - 1;
  for (const [from, to] of [[g0, end], [g0 + 2, g0 + 4], [g0, quran.ayahAt(2, 5)!.g0]]) expect(lastWord(lengths, from, expected(from, to))).toBe(to);
  expect(lastWord(lengths, g0)).toBe(g0);
});

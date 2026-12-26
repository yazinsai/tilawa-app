/**
 * Where a skipped passage ends. The checker places a skip at its first word, with the phonemes it expected over all of
 * it: the reference's phoneme count per word turns that length back into the last word, as the SDK itself does.
 */
import { REFERENCE } from "@tilawa/core";
import type { ReferenceAssetV6 } from "@tilawa/core";
import { readText } from "./assets";

/** Phonemes per word, by `g`. */
export const phonemesPerWord = ({ dict, packedAyahs }: ReferenceAssetV6): Uint8Array =>
  Uint8Array.from(packedAyahs!.flatMap(([, , words]) => words.map((w) => dict![w][1].length)));

export function lastWord(lengths: Uint8Array, g: number, expected = ""): number {
  let left = expected.length - lengths[g];
  while (left > 0 && g + 1 < lengths.length) left -= lengths[++g];
  return g;
}

let lengths: Uint8Array | undefined;

/** The last word of the passage that starts at `g`; `g` itself when the reference can't be read. Loads it once, on the first skip. */
export function endOfPassage(g: number, expected?: string): number {
  try {
    lengths ??= phonemesPerWord(JSON.parse(readText(REFERENCE.path)));
    return lastWord(lengths, g, expected);
  } catch (e) {
    if (__DEV__) console.warn("[tilawa] no reference to measure a skip with", e);
    return g;
  }
}

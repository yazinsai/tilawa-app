import { createHash } from "node:crypto";
import tajweed from "../../../assets/quran/tajweed.json";
import built from "../../../assets/fonts/TilawaTajweed.json";
import { quran } from "../../quran/data";
import { palettes } from "../../ui/theme";
import palette from "../tajweed-palette.json";
import { RULES, tajweedPieces, tajweedText } from "../tajweed";

const g = (surah: number, ayah: number, word: number) => quran.gOf({ surah, ayah, word })!;
const nfc = (list: string[]) => list.map((s) => s.normalize("NFC")); // signs over one letter may be typed in any order
const marked = (n: number) => nfc((tajweedPieces(n) ?? []).filter((p) => p.rule).map((p) => p.rule + p.text));

test("cutting a word into colours never changes its text, over the whole Quran", () => {
  expect(tajweed).toHaveLength(quran.ayahs.length);
  let coloured = 0;
  for (let n = 0; n < quran.wordCount; n++) {
    const pieces = tajweedPieces(n);
    if (!pieces) continue;
    coloured++;
    if (pieces.map((p) => p.text).join("") !== quran.wordText(n)) throw new Error(`g ${n}: ${quran.wordText(n)}`);
    if (!pieces.every((p) => p.text && (!p.rule || RULES.includes(p.rule)))) throw new Error(`g ${n}: a bad piece`);
  }
  expect(coloured).toBeGreaterThan(50000);
});

test("each rule lands on its letters", () => {
  expect(marked(g(1, 7, 9))).toEqual(nfc(["sٱل", "hضَّ", "lآ", "jي"])); // ٱلضَّآلِّينَ
  expect(marked(g(2, 5, 1))).toEqual(nfc(["sو۟", "wٰٓ"])); // أُو۟لَٰٓئِكَ
  expect(marked(g(2, 4, 8))).toEqual(nfc(["gن"])); // مِن before قَبْلِكَ
  expect(marked(g(2, 8, 3))).toEqual(nfc(["sن"])); // مَن before يَقُولُ, which takes the ghunna
  expect(marked(g(2, 8, 4))).toEqual(nfc(["gيَ", "hقُ"]));
  expect(marked(g(112, 1, 4))).toEqual(nfc(["qدٌ"])); // أَحَدٌ, where the reader stops
  expect(marked(g(1, 2, 1))).toEqual([]); // ٱلْحَمْدُ: the alif that opens an āyah is read
  expect(marked(g(1, 2, 2))).toEqual([]);
});

test("the Android fonts were built and checked with the very texts and colours the app uses", () => {
  const texts = new Set<string>();
  for (let n = 0; n < quran.wordCount; n++) {
    const pieces = tajweedPieces(n);
    if (pieces) texts.add(tajweedText(pieces));
  }
  // Out of date? npm run build:tajweed, then python3 tools/build-tajweed-font.py.
  expect(createHash("sha256").update([...texts].sort(byCodePoint).join("\n")).digest("hex")).toBe(built.sha256);
  expect(texts.size).toBe(built.words);
  expect(palette).toEqual(built.colours);
});

/** Python's order: by code point. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const luminance = (hex: string) => {
  const [r, gr, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test.each(["light", "dark"] as const)("the %s colours stand out on the paper: 4.5:1, and 3:1 for a letter that isn't read", (scheme) => {
  for (const rule of RULES) expect(contrast(palette[scheme][rule], palettes[scheme].paper)).toBeGreaterThanOrEqual(rule === "s" ? 3 : 4.5);
});

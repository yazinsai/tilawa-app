/** Tajweed colours: which letters of a word take which rule's colour, and how each platform draws them. */
import { isLoaded, loadAsync } from "expo-font";
import { useEffect, useState } from "react";
import { quran } from "../quran/data";
import { useSetting } from "../ui/settings";
import { fonts, useColors } from "../ui/theme";
import palette from "./tajweed-palette.json";
import { TAJWEED_FONTS } from "./tajweedFont";

/** A rule's code in assets/quran/tajweed.json (tools/tajweed-rules.mjs says what each covers). */
export type Rule = keyof typeof palette.light;
/** In the order the legend lists them. */
export const RULES: Rule[] = ["l", "w", "j", "g", "q", "h", "s"];
export type Scheme = keyof typeof palette;
export type Piece = { text: string; rule?: Rule };

export const tajweedColor = (scheme: Scheme, rule: Rule) => palette[scheme][rule];

/** Each āyah's words by its first `g`, read the first time a page is coloured: a reader without colours never loads it. */
let rows: Map<number, string | string[]> | undefined;

function spansOf(g: number): string {
  rows ??= new Map((require("../../assets/quran/tajweed.json") as string[]).map((row, i) => [quran.ayahs[i].g0, row]));
  const { g0 } = quran.ayahOfG(g);
  let row = rows.get(g0) ?? "";
  if (typeof row === "string") rows.set(g0, (row = row.split(" ")));
  return row[g - g0];
}

/** A word cut where its colour changes; null when no letter of it is coloured. `only` keeps one rule, for the legend. */
export function tajweedPieces(g: number, only?: Rule): Piece[] | null {
  const spans = spansOf(g);
  if (!spans) return null;
  const word = quran.wordText(g);
  const out: Piece[] = [];
  let done = 0;
  for (let k = 0; k < spans.length; k += 3) {
    const rule = spans[k] as Rule;
    if (only && rule !== only) continue;
    const at = parseInt(spans[k + 1], 36);
    if (at > done) out.push({ text: word.slice(done, at) });
    done = at + parseInt(spans[k + 2], 36);
    out.push({ text: word.slice(at, done), rule });
  }
  if (done < word.length) out.push({ text: word.slice(done) });
  return out;
}

/**
 * Android shapes each colour of a nested text on its own, which takes the letters of a word apart. There a coloured word
 * stays one text in a font that colours it (tools/build-tajweed-font.py): an invisible character after a letter gives
 * the letter its rule's colour, and SIGN colours only the sign before it, a tanwīn or a small meem.
 */
const COLOUR: Record<Rule, string> = { l: "\u2061", w: "\u2062", j: "\u2063", g: "\u2064", q: "\u206A", h: "\u206B", s: "\u206C" };
const SIGN = "\u206D";
const SIGNS = "\\u034F\\u064B-\\u065F\\u06D6-\\u06E4\\u06E7\\u06E8\\u06EA-\\u06ED\\u08D3-\\u08F2\\u08F4-\\u08FF";
const LETTER = new RegExp(`[^${SIGNS}][${SIGNS}]*|^[${SIGNS}]+`, "g");
const BARE_SIGN = new RegExp(`^[${SIGNS}]`);

export const tajweedText = (pieces: Piece[]) =>
  pieces.map(({ text, rule }) => (rule ? text.replace(LETTER, (l) => l + (BARE_SIGN.test(l) ? SIGN : COLOUR[rule])) : text)).join("");

/** The colours to draw words in, or undefined when they are off (or, on Android, until their font has loaded). */
export function useTajweed(always = false): Scheme | undefined {
  const on = useSetting("tajweed") || always;
  const { scheme } = useColors();
  const font = fonts.tajweed[scheme];
  // Kept in state: React Compiler would cache a call to isLoaded made while rendering, and the page would stay plain.
  const [loaded, setLoaded] = useState<string[]>(() => Object.values(fonts.tajweed).filter(isLoaded));
  const ready = !TAJWEED_FONTS || loaded.includes(font);
  useEffect(() => {
    if (!on || ready || !TAJWEED_FONTS) return;
    let gone = false;
    // Without the font the page keeps its plain ink, which is right too.
    loadAsync({ [font]: TAJWEED_FONTS[scheme] }).then(() => !gone && setLoaded((l) => [...l, font]), console.warn);
    return () => void (gone = true);
  }, [on, ready, font, scheme]);
  return on && ready ? scheme : undefined;
}

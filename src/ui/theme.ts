import { Platform, useColorScheme } from "react-native";
import { useSetting } from "./settings";

/**
 * Fajr: the hour of recitation. Dark is a quiet near-black night, light is paper at dawn. Tilawa blue is
 * the brand, used small: the mic, buttons, links and what is selected. Surfaces and text stay neutral; the dawn gold is the light, kept for what the reciter's voice touches (the current
 * word, the listening mic, the khatma's sun). The checker colour is reserved for confirmed mistakes, and teal
 * for pronunciation notes.
 */
export const palettes = {
  light: {
    paper: "#FBF8F1",
    ink: "#181920",
    /** Words already said: about half ink. */
    said: "rgba(24,25,32,0.5)",
    /** Secondary UI text, kept above 4.5:1 on paper. */
    muted: "rgba(24,25,32,0.68)",
    faint: "rgba(24,25,32,0.06)",
    rule: "rgba(24,25,32,0.13)",
    accent: "#2734CC", // tilawa.dev's #1B29E0, softened for paper
    /** Behind white: the mic, primary buttons and switches. The same blue by day; at night deeper than the text accent. */
    fill: "#2734CC",
    onFill: "#FBF8F1",
    wash: "rgba(39,52,204,0.08)",
    /** The dawn light, and what sits on it. */
    light: "#E7A93F",
    onLight: "#2B1C04",
    /** The current word: lit, in a deep blue. */
    lit: "rgba(238,178,84,0.34)",
    current: "#1B2380",
    checker: "#A63A50", // hsl(348 48% 44%)
    /** Pronunciation notes: a teal, apart from the checker, the gold and the blue. */
    note: "#0F6B66",
    noteWash: "rgba(15,107,102,0.10)",
    /** Behind a word missed in earlier sessions: a plum, apart from the current word's gold and the marks under a word. */
    missed: "rgba(126,58,164,0.20)",
    gold: "#A1680F",
    sheet: "#F7F2E7",
    /** A surface that sits above the paper or the sheet: a grouped card, the selected segment. */
    raised: "#FFFDF8",
    /** The chosen segment of a segmented control. */
    selected: "#FFFDF8",
    scrim: "rgba(14,15,22,0.34)",
  },
  dark: {
    paper: "#0C0D12",
    ink: "#EDE6D6",
    said: "rgba(237,230,214,0.48)",
    muted: "rgba(237,230,214,0.68)",
    faint: "rgba(237,230,214,0.07)",
    rule: "rgba(237,230,214,0.15)",
    accent: "#9DAAFF", // the blue lifted for contrast on the night
    fill: "#3F4DE0",
    onFill: "#F5F3EE",
    wash: "rgba(157,170,255,0.14)",
    light: "#F0BC6A",
    onLight: "#231703",
    lit: "rgba(240,188,106,0.20)",
    current: "#F6CC85",
    checker: "#E08299",
    note: "#74C9C0",
    noteWash: "rgba(116,201,192,0.13)",
    missed: "rgba(190,132,230,0.32)",
    gold: "#D9A441",
    sheet: "#14151B",
    raised: "#20222B",
    selected: "#343743",
    scrim: "rgba(0,0,0,0.6)",
  },
};

export type Palette = (typeof palettes)["light"];

export const fonts = {
  /** The Mushaf face: DigitalKhatt New Madina draws the āyah rosette from U+06DD + digits. */
  quran: Platform.select({ ios: "DigitalKhatt New Madina", default: "DigitalKhatt-NewMadina" }),
  arabic: "IBMPlexSansArabic-Regular",
  arabicBold: "IBMPlexSansArabic-SemiBold",
  /** Titles and figures in English: tilawa.dev's face. Loaded by the root layout. */
  display: "BricolageGrotesque-SemiBold",
};

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 };
/** Minimum touch target, pt. */
export const TOUCH = 44;

/**
 * No colour, for anything that transitions (Reanimated CSS transitions). "transparent" and every clear black are the
 * number 0, which Android's renderer reads as "no colour set" and skips, so a word fading to them kept its last colour.
 */
export const CLEAR = "rgba(255,255,255,0)";
/** Corner radii: controls, grouped cards, sheets and panels. */
export const radius = { control: 14, card: 20, panel: 28 };

export function useColors() {
  const pref = useSetting("theme");
  const system = useColorScheme();
  const scheme = pref === "system" ? (system === "dark" ? "dark" : "light") : pref;
  return { scheme, c: palettes[scheme] };
}

/**
 * UI type. English: the system face for reading, Bricolage Grotesque for titles and figures. Arabic: IBM Plex Sans
 * Arabic throughout. Sizes follow Dynamic Type.
 */
export function type(rtl: boolean) {
  const regular = rtl ? { fontFamily: fonts.arabic } : {};
  const bold = rtl ? { fontFamily: fonts.arabicBold } : { fontWeight: "600" as const };
  const display = rtl ? { fontFamily: fonts.arabicBold } : { fontFamily: fonts.display };
  return {
    /** A screen's name, and the welcome's headlines. */
    display: { ...display, fontSize: rtl ? 28 : 32, lineHeight: rtl ? 46 : 37, letterSpacing: rtl ? 0 : -0.3 },
    title: { ...display, fontSize: rtl ? 19 : 21, lineHeight: rtl ? 32 : 26 },
    body: { ...regular, fontSize: 16, lineHeight: rtl ? 26 : 22 },
    small: { ...regular, fontSize: 13, lineHeight: rtl ? 21 : 18 },
    label: { ...bold, fontSize: 13, lineHeight: rtl ? 21 : 18 },
    /** The word under a bar icon. */
    caption: { ...regular, fontSize: 11, lineHeight: rtl ? 18 : 14 },
    button: { ...bold, fontSize: 16, lineHeight: rtl ? 24 : 20 },
    figure: { ...display, fontSize: 30, lineHeight: rtl ? 44 : 36, fontVariant: ["tabular-nums" as const] },
    /** The one number a screen is about. */
    hero: { ...display, fontSize: 56, lineHeight: rtl ? 76 : 60, letterSpacing: rtl ? 0 : -1.8, fontVariant: ["tabular-nums" as const] },
  };
}

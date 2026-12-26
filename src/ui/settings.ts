import { useSyncExternalStore } from "react";
import { db } from "../progress/db";
import { applyCheckingLevel, CHECKING_PRESETS, type CheckingLevel } from "../recite/pronunciation";

export type { CheckingLevel };

export type Settings = {
  checkingLevel: CheckingLevel;
  theme: "system" | "light" | "dark";
  lang: "system" | "en" | "ar";
  mode: "page" | "continuous";
  /** Continuous mode's Quran font size, pt. */
  fontSize: number;
  /** Share short recordings of flagged moments: unasked until the one-time sheet is answered. */
  share: "unasked" | "yes" | "no";
  /** Pseudonymous id sent with reports, so several reports can be told apart by voice, never by person. */
  contributor: string;
  /** The current khatma, counted from 1. */
  khatma: number;
  /** Last read page: the page in view, or where the tracker last was; 0 before any reading. */
  lastPage: number;
  /** Keep listening when the app leaves the foreground (phone locked, another app opened). */
  background: boolean;
  /** The welcome has been seen (or skipped). */
  onboarded: boolean;
  /** Epoch ms before which no report upload goes out: the server's last request to wait, kept across restarts. */
  reportsNotBefore: number;
  /** Pronunciation Mode: also check how each word is said. Off keeps the app to memorization mistakes. */
  pronunciation: boolean;
  /** The pronunciation groups to check (`PronGroup`s, see src/recite/pronunciation.ts). */
  pronunciationGroups: string[];
  /** A haptic on each memorization mistake as it shows. */
  alerts: boolean;
  /** A short sound on each memorization mistake as it shows; the mic hears silence meanwhile. Applies from the next take. */
  sound: boolean;
  /** Hide mode: show the next word as a hint when the reader stalls. */
  prompt: boolean;
  /** Teacher mode: hold the reader at each memorization mistake until they say it right or skip it. */
  teacher: boolean;
  /** Mark the words missed in earlier hide-mode sessions on the page. */
  missed: boolean;
  /** Mark them in hide mode too, where the mark gives away which words are hard. */
  missedInHide: boolean;
  /** Debug view: show the listener's phonemes, the tracker and the checker live while reciting. Applies from the next take. */
  debug: boolean;
};

const DEFAULTS: Settings = { theme: "system", lang: "system", mode: "page", fontSize: 28, share: "unasked", contributor: "", khatma: 1, lastPage: 0, background: false, onboarded: false, reportsNotBefore: 0, ...applyCheckingLevel("normal"), alerts: true, sound: false, prompt: true, teacher: false, missed: true, missedInHide: false, debug: false };

function load(): Settings {
  const rows = db.getAllSync<{ key: string; value: string }>("SELECT key, value FROM settings");
  const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  const level = Object.hasOwn(CHECKING_PRESETS, stored.checkingLevel) ? stored.checkingLevel : "normal";
  return { ...DEFAULTS, ...applyCheckingLevel(level), ...stored, checkingLevel: level };
}

let settings = load();
const listeners = new Set<() => void>();

export const getSettings = () => settings;

export function setSettings(patch: Partial<Settings>) {
  if (patch.checkingLevel) patch = { ...applyCheckingLevel(patch.checkingLevel), ...patch };
  settings = { ...settings, ...patch };
  for (const [key, value] of Object.entries(patch))
    db.runSync("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, JSON.stringify(value));
  for (const l of listeners) l();
}

export const subscribeSettings = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings);
export const useSetting = <K extends keyof Settings>(key: K): Settings[K] => useSyncExternalStore(subscribeSettings, () => settings[key]);

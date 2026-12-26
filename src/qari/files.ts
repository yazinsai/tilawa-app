/**
 * An āyah's recording and word timings, from Quran Foundation (Quran.com), fetched when the reader asks to hear one of
 * its words and never before. The request names the reciter and the āyah and nothing else.
 *
 * What was fetched stays in the cache directory, which neither OS backs up, so hearing it again needs no network. Quran
 * Foundation's terms let an app keep recordings for a week (assets/quran/SOURCES.md): `tidy` deletes older ones, at
 * launch, when the app comes back to the front and after each download, and the oldest once they pass KEEP_BYTES.
 */
import { Directory, File, Paths } from "expo-file-system";
import type { Reciter } from "./reciters";
import { entriesOf } from "./timing";
import type { Entry } from "./timing";

/**
 * Quran.com's open API. It is deprecated since 2026-12-01, still online with no end date announced; its successor has the same
 * paths and answers but needs credentials that may only live on a server. A build that has such a server points here.
 */
const API = process.env.EXPO_PUBLIC_TILAWA_RECITATIONS_URL || "https://api.quran.com/api/v4";
/** Where the API's relative audio paths live. */
const AUDIO = "https://verses.quran.foundation/";

export const KEEP_MS = 7 * 24 * 60 * 60_000;
export const KEEP_BYTES = 40_000_000;

/** No answer from the server, or not in time: most likely the phone is offline. */
export class Unreachable extends Error {}

export type AyahAudio = { file: File; entries: Entry[]; cached: boolean };

const root = new Directory(Paths.cache, "qari");
/** A recording and its timings: `<reciter>-<surah>-<ayah>.<epoch ms it was fetched>`, `.mp3` and `.json`. */
const NAME = /^(\d+-\d+-\d+)\.(\d+)\.(mp3|json)$/;

const files = () => (root.exists ? root.list().filter((f): f is File => f instanceof File) : []);
const fresh = (at: number, now: number) => at <= now && now - at < KEEP_MS;

/** Deletes recordings past KEEP_MS, then the oldest ones until the rest fit in KEEP_BYTES. The newest always stays. */
export function tidy(now = Date.now()) {
  const kept = new Map<string, { at: number; bytes: number; files: File[] }>();
  for (const f of files()) {
    const m = NAME.exec(f.name);
    if (!m || !fresh(Number(m[2]), now)) {
      f.delete();
      continue;
    }
    const id = `${m[1]}.${m[2]}`;
    const e = kept.get(id) ?? { at: Number(m[2]), bytes: 0, files: [] };
    kept.set(id, { ...e, bytes: e.bytes + (f.size ?? 0), files: [...e.files, f] });
  }
  let bytes = 0;
  [...kept.values()]
    .sort((a, b) => b.at - a.at)
    .forEach((e, i) => {
      bytes += e.bytes;
      if (i && bytes > KEEP_BYTES) for (const f of e.files) f.delete();
    });
}

function find(key: string, now: number): AyahAudio | null {
  const mine = files().flatMap((file) => {
    const m = NAME.exec(file.name);
    return m?.[1] === key && fresh(Number(m[2]), now) ? [{ file, at: m[2], kind: m[3] }] : [];
  });
  for (const json of mine.filter((f) => f.kind === "json")) {
    const mp3 = mine.find((f) => f.kind === "mp3" && f.at === json.at);
    if (!mp3) continue;
    try {
      return { file: mp3.file, entries: JSON.parse(json.file.textSync()) as Entry[], cached: true };
    } catch {
      // Cut short as the app closed: fetch it again.
      for (const f of [json, mp3]) f.file.delete();
    }
  }
  return null;
}

/** One GET, without cookies. A refusal is an error of its own; anything else that goes wrong is the network's. */
async function get<T>(url: string, signal: AbortSignal, read: (r: Response) => Promise<T>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal, credentials: "omit" });
  } catch (e) {
    throw new Unreachable(String(e));
  }
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return read(res).catch((e) => {
    throw new Unreachable(String(e));
  });
}

/** The API gives a full address, one without its scheme, or a path under AUDIO. */
export function audioUrl(url: string): string {
  const full = url.startsWith("//") ? `https:${url}` : /^https?:\/\//.test(url) ? url : `${AUDIO}${url}`;
  return full.replace(/^http:/, "https:");
}

/** `surah:ayah` by `reciter`: from the phone when it was heard this week, else from Quran.com within `waitMs`. */
export async function ayahAudio(reciter: Reciter, surah: number, ayah: number, signal: AbortSignal, waitMs: number): Promise<AyahAudio> {
  const key = `${reciter.id}-${surah}-${ayah}`;
  const had = find(key, Date.now());
  if (had) return had;
  const ctl = new AbortController();
  const abort = () => ctl.abort();
  signal.addEventListener("abort", abort);
  if (signal.aborted) abort();
  const timer = setTimeout(abort, waitMs);
  try {
    const answer = await get(`${API}/recitations/${reciter.id}/by_ayah/${surah}:${ayah}?fields=segments`, ctl.signal, (r) => r.json());
    const found = answer?.audio_files?.[0];
    if (typeof found?.url !== "string") throw new Error(`No recording of ${key}`);
    const mp3 = await get(audioUrl(found.url), ctl.signal, async (r) => new Uint8Array(await r.arrayBuffer()));
    if (ctl.signal.aborted) throw new Unreachable("cancelled");
    const entries = entriesOf(found.segments);
    root.create({ intermediates: true, idempotent: true });
    const name = `${key}.${Date.now()}`;
    const file = new File(root, `${name}.mp3`);
    // The timings go last: a recording counts as kept only once both are there.
    await file.write(mp3);
    await new File(root, `${name}.json`).write(JSON.stringify(entries));
    tidy();
    return { file, entries, cached: false };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

/** Lets go of a recording that didn't decode (a sign-in page answered instead), so the next try fetches it again. */
export function forget(audio: AyahAudio) {
  const stem = audio.file.name.replace(/mp3$/, "");
  for (const f of files()) if (f.name.startsWith(stem)) f.delete();
}

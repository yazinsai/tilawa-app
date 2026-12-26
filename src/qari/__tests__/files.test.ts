import { fs } from "../../../__mocks__/expo-file-system";
import { audioUrl, ayahAudio, forget, KEEP_BYTES, KEEP_MS, tidy, Unreachable } from "../files";
import { RECITERS } from "../reciters";

const husary = RECITERS[0];
const NOW = 1_800_000_000_000;
const signal = () => new AbortController().signal;
const recordings = () => [...fs.files.keys()].filter((f) => f.startsWith("file:///cache/qari/") && f.endsWith(".mp3"));

const answer = { audio_files: [{ url: "//mirrors.example/001001.mp3", segments: [["0", "1", "0", "500"]] }] };
const server = jest.fn(async (url: string, _init?: RequestInit): Promise<unknown> =>
  url.endsWith(".mp3") ? { ok: true, arrayBuffer: async () => new Uint8Array(1000).buffer } : { ok: true, json: async () => answer });

beforeEach(() => {
  fs.reset();
  server.mockClear();
  globalThis.fetch = server as unknown as typeof fetch;
  jest.useFakeTimers({ now: NOW, doNotFake: ["setImmediate"] });
});
afterEach(() => jest.useRealTimers());

test("an āyah is fetched once, without cookies, and heard again from the phone", async () => {
  const first = await ayahAudio(husary, 1, 1, signal(), 1000);
  expect(first).toMatchObject({ cached: false, entries: [[0, 1, 0, 500]] });
  expect(server.mock.calls.map(([url]) => url)).toEqual(["https://api.quran.com/api/v4/recitations/6/by_ayah/1:1?fields=segments", "https://mirrors.example/001001.mp3"]);
  for (const [, init] of server.mock.calls) expect(init).toMatchObject({ credentials: "omit" });
  const again = await ayahAudio(husary, 1, 1, signal(), 1000);
  expect(again).toMatchObject({ cached: true, entries: [[0, 1, 0, 500]] });
  expect(again.file.uri).toBe(first.file.uri);
  expect(server).toHaveBeenCalledTimes(2);
  // Another reciter's is another recording.
  await ayahAudio(RECITERS[1], 1, 1, signal(), 1000);
  expect(server).toHaveBeenCalledTimes(4);
});

test("a recording is deleted once it is a week old, and never played after", async () => {
  await ayahAudio(husary, 1, 1, signal(), 1000);
  jest.setSystemTime(NOW + KEEP_MS - 1);
  tidy();
  expect(recordings()).toHaveLength(1);
  jest.setSystemTime(NOW + KEEP_MS);
  await ayahAudio(husary, 1, 1, signal(), 1000);
  expect(server).toHaveBeenCalledTimes(4);
  expect(recordings()).toEqual([`file:///cache/qari/6-1-1.${NOW + KEEP_MS}.mp3`]);
});

test("past the size limit the oldest recordings go first, and the newest always stays", async () => {
  const big = new Uint8Array(KEEP_BYTES * 0.4);
  server.mockImplementation(async (url) => (url.endsWith(".mp3") ? { ok: true, arrayBuffer: async () => big.buffer } : { ok: true, json: async () => answer }));
  for (const ayah of [1, 2, 3]) {
    await ayahAudio(husary, 1, ayah, signal(), 1000);
    jest.setSystemTime(Date.now() + 1000);
  }
  expect(recordings().map((f) => /6-1-(\d)/.exec(f)![1])).toEqual(["2", "3"]);
});

test("no network, a cut download and a slow one are unreachable; a refusal by the server is not", async () => {
  server.mockRejectedValueOnce(new TypeError("Network request failed"));
  await expect(ayahAudio(husary, 1, 1, signal(), 1000)).rejects.toBeInstanceOf(Unreachable);
  server.mockResolvedValueOnce({ ok: true, json: () => Promise.reject(new SyntaxError("<html>")) });
  await expect(ayahAudio(husary, 1, 1, signal(), 1000)).rejects.toBeInstanceOf(Unreachable);

  server.mockImplementationOnce((_url, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
  const slow = ayahAudio(husary, 1, 1, signal(), 1000).catch((e) => e);
  await jest.advanceTimersByTimeAsync(1000);
  expect(await slow).toBeInstanceOf(Unreachable);

  server.mockResolvedValueOnce({ ok: false, status: 410 });
  const refused = await ayahAudio(husary, 1, 1, signal(), 1000).catch((e) => e);
  expect(refused).not.toBeInstanceOf(Unreachable);
  expect(refused.message).toMatch(/^410 /);
  expect(recordings()).toEqual([]);
});

test("a recording that didn't decode is let go of, and fetched again", async () => {
  forget(await ayahAudio(husary, 1, 1, signal(), 1000));
  expect(fs.files.size).toBe(0);
  await ayahAudio(husary, 1, 1, signal(), 1000);
  expect(server).toHaveBeenCalledTimes(4);
});

test("timings cut short as the app closed are fetched again", async () => {
  await ayahAudio(husary, 1, 1, signal(), 1000);
  const timings = [...fs.files.keys()].find((f) => f.endsWith(".json"))!;
  fs.files.set(timings, new TextEncoder().encode("[[0,1,"));
  expect(await ayahAudio(husary, 1, 1, signal(), 1000)).toMatchObject({ cached: false, entries: [[0, 1, 0, 500]] });
  expect(recordings()).toHaveLength(1);
});

test("audio addresses come whole, without a scheme, or as a path", () => {
  expect(audioUrl("Alafasy/mp3/001001.mp3")).toBe("https://verses.quran.foundation/Alafasy/mp3/001001.mp3");
  expect(audioUrl("//mirrors.quranicaudio.com/a.mp3")).toBe("https://mirrors.quranicaudio.com/a.mp3");
  expect(audioUrl("http://verses.quran.com/a.mp3")).toBe("https://verses.quran.com/a.mp3");
});

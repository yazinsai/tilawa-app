# Reference

## Layout

| Path | What it does |
|---|---|
| `src/recite/` | The recitation module, and the only code that starts the SDK. Engine, microphone, sessions, state |
| `src/quran/` | Lookups between the SDK's word positions, pages and display text |
| `src/reader/` | The Mushaf page, continuous scroll, word highlighting, mistake sheets |
| `src/progress/` | Reading history and memorization results, in SQLite |
| `src/reports/` | Opt-in problem reports |
| `src/qari/` | A qari saying a word: the reciters, word timings, downloads and their one-week cache, playback |
| `src/ui/`, `src/welcome/` | Theme, English and Arabic strings, onboarding |
| `app/` | Screens (expo-router) |
| `plugins/` | Expo config plugin that makes ONNX Runtime build on iOS and Android |
| `tools/` | Fetches the model and test clips, builds and checks the Quran data |

Inside `src/recite/`:

| File | What it does |
|---|---|
| `engine.ts` | Loads the bundled model with `createTilawa` |
| `assets.ts` | Copies the bundled files to disk and checks their sha256 |
| `audio.ts` | 16 kHz mono microphone audio, calls and interruptions |
| `take.ts` | One recitation: start, pause, resume, stop, moving from one surah to the next |
| `events.ts`, `state.ts`, `store.ts` | SDK events reduced into one state, with React hooks |
| `pronunciation.ts` | The checks offered in Settings, mapped to the SDK's classes |
| `tape.ts` | The last five minutes of audio, in memory, for reports |

## Word positions

The SDK names a word `{ surah, ayah, word }`, counting from 1. The app also uses `g`, one 0-based index over all 77,433 words in Quran order. `quran.gOf(ref)` and `quran.refOf(g)` convert between them, `quran.wordText(g)` gives the text and `quran.pageOfG(g)` the page.

## Recite on a simulator

Simulators have no useful microphone, so development builds can play a reciter's recording through the same path as the mic. It needs ffmpeg.

```sh
node tools/fetch-clip.mjs 1 1 7                    # Al-Fātiḥah, from everyayah.com
node tools/fetch-clip.mjs 2 1 5 Alafasy_128kbps 3  # Al-Baqarah 1–5 with āyah 3 left out
```

Open the page the clip starts on, then tap the clip under **Display**. Clips for other passages show up once you add them to `DEV_CLIPS` in `src/reader/session.ts`. Clips stay in `.dev-clips/`, which git ignores.

## Network and privacy

The model ships inside the app, so recitation works offline. This app passes `telemetry: false` to `createTilawa`. The SDK sends anonymous usage counts by default, so decide which you want in yours: see [the SDK's telemetry page](https://github.com/yazinsai/tilawa/blob/main/docs/telemetry.md).

Audio leaves the phone only as a problem report the reader chose to share. Settings → Send feedback sends a written note, without audio, to `/api/v1/feedback` on the same server. Both are off in your build unless you set `EXPO_PUBLIC_TILAWA_INGEST_KEY` in `.env`. To collect them on your own server, set `EXPO_PUBLIC_TILAWA_REPORT_ENDPOINT` too. `node tools/report-sink.mjs` runs a local stand-in.

**Hear a qari** needs the network the first time a word's āyah is heard. When the reader taps it on a mistake or note, or has turned on "Qari after my attempt" for Teacher mode, the app asks `api.quran.com` for that āyah's recording and word timings and downloads the recording from Quran Foundation's audio hosts. The requests carry the reciter and the āyah, with no cookies, id or audio of the reader's; the servers see the phone's internet address, as any server does. Nothing is fetched before that. Recordings stay in the cache directory for up to 7 days and 40 MB, so hearing a word again needs no network.

The mic never hears the qari. From a sheet, a take that is listening pauses with its mic off and carries on after. In Teacher mode the mic stays up, and the take drops its audio from the start of the attempt's playback until 300 ms after the qari's word.

That API is the open one, which Quran Foundation [deprecated on 2026-12-01](https://api-docs.quran.foundation/docs/quickstart/migration/). It still answers, with no end date announced. The API that replaces it has the same paths and answers but needs credentials that must stay on a server. If you run one that adds them, set `EXPO_PUBLIC_TILAWA_RECITATIONS_URL` to its address, without the final `/recitations`. If the open API goes away first, the button says the recitation isn't available and everything else works as before. Terms and credits are in [SOURCES.md](../assets/quran/SOURCES.md#qari-recordings-not-in-this-repository).

## Quran data

`assets/quran/` is already built. `npm run build:quran` rebuilds it, and `npm run verify:quran` checks all 6,236 āyāt and 604 pages against the SDK. Sources and terms are in [SOURCES.md](../assets/quran/SOURCES.md).

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run verify:quran
```

## Page turns on iOS

`package.json` turns on Reanimated's `IOS_SYNCHRONOUSLY_UPDATE_UI_PROPS`. Without it the page beneath a turn, and the turn's shadow, fall behind the finger while the next page mounts. It is a build-time flag: run `pod install` after changing it.

## Before you publish your own app

- Change `name`, `slug`, `scheme`, `ios.bundleIdentifier` and `android.package` in `app.json`.
- Replace the icons and splash images in `assets/images/`, and the links in `app/about.tsx`.
- Write your own privacy policy, and match the privacy manifest in `app.json` to what your app collects.
- Keep the credits in `app/about.tsx`.
- Read [the SDK's notices](https://github.com/yazinsai/tilawa/blob/main/NOTICE.md) for the models' licence and credits.

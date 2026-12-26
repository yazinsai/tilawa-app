# Quran data sources

`tools/build-quran.mjs` builds `quran.json` and `layout.json` from the sources below (`npm run build:quran`, cached in `.cache/`). `npm run verify:quran` checks the result. Retrieved 2026-11-30.

## Word positions

The SDK's `WordRef.word` is **1-based**. `loadReferenceIndex` in `@tilawa/core` (`src/engine/reference.ts`) numbers the words of each ref-v2 āyah `word: i + 1`, where `i` indexes the āyah's `w` array. `PositionEvent` and `CheckerEvent` carry these `WordRef`s.

`g` is a **0-based** index over every ref-v2 word in Quran order (77,433 words). For `{ surah, ayah, word }`, `g = ayahs[k].g0 + word - 1` and the display text is `ayahs[k].words[word - 1]`.

## Sources

| Data | Source | Version | License |
| --- | --- | --- | --- |
| Line layout: page, line, line kind, centered, which words sit on each line, word text | [QUL, Digital Khatt (KFGQPC V2 1421H print) layout](https://qul.tarteel.ai/resources/mushaf-layout/21), layout 21. The build reads QUL's public layout pages, `https://qul.tarteel.ai/resources/mushaf-layout/21?page=1..604`. | as served 2026-11-30 | QUL's licence page says "We don't have copyright information for this resource." The layout copies the King Fahd Glorious Quran Printing Complex 1421H Madina print. |
| Word text | Embedded in those layout pages: QUL's Digital Khatt V2 script ([QUL quran-script 48](https://qul.tarteel.ai/resources/quran-script/48), word by word). QUL script 312 is KFGQPC Hafs, not DigitalKhatt. | same | same as above |
| SDK words (ref-v2) | `assets/ref-v2.json` in the npm package [`@tilawa/core@1.0.0-rc.1`](https://www.npmjs.com/package/@tilawa/core) | sha256 `f236384ea91e81ad554ba2777bc4073c3ff41e34120343a8a474571c577b7727` | MIT |
| Surah names (Arabic, transliterated), āyah counts, Meccan/Medinan, juz starts | [Tanzil `quran-data.js`](https://tanzil.net/res/text/metadata/quran-data.js) | Quran Metadata 1.0 | CC BY 3.0, Tanzil.info |
| Font `assets/fonts/DigitalKhatt-NewMadina.ttf` | `DigitalKhattNewMadina-VF.ttf` from [DigitalKhatt/typesetting release fonts-v0.1.0](https://github.com/DigitalKhatt/typesetting/releases/tag/fonts-v0.1.0) | fonts-v0.1.0, sha256 `9daf0806fc7f1b79acdfbd23f3e3ec5c31b6e006329117590e7f239b9a62753b` | SIL OFL 1.1. © 2020-2025 Amine Anane, © 2024-2025 Tarteel Inc. |

**Credit line (About screen):** Mushaf layout and text from the Quranic Universal Library (Tarteel), after the King Fahd Complex Madina Mushaf (1421H). DigitalKhatt New Madina font by Amine Anane (SIL OFL 1.1). Surah metadata from Tanzil.info (CC BY 3.0).

## Mapping QUL words to SDK words

`ref-v3` (`@tilawa/core@2.0.0`, the reference the app now ships) has the same 77,433 words with the same text as ref-v2, so this mapping holds for both; `npm run verify:quran` checks it against the installed SDK.

QUL and ref-v2 agree word for word in 6,235 of 6,236 āyāt, and each pair has the same letter skeleton. The build checks every token's skeleton and stops on any mismatch, any SDK word left without a token, or any token past its āyah's end.

The one exception: **37:130**. QUL stores `إِلْ يَاسِينَ` as one word with a space inside, while ref-v2 counts `إِلْ` and `يَاسِينَ` as two. The build splits at that space, which gives one token per SDK word.

QUL already splits `بَعْدَ مَا` (2:181, 8:6, 13:37) the way ref-v2 does. The merged-word handling in `tilawa-site/src/lib/quran-words.ts` applies to a different text and isn't needed here.

## Line-break checks

- **DigitalKhatt's own text** (`quran_text_madina.ts` in [DigitalKhatt/digitalkhatt-js](https://github.com/DigitalKhatt/digitalkhatt-js)) agrees on 9,042 of 9,046 lines. It differs on pages 27 and 254 only.
- **quran.com API v4** (mushaf 1, KFGQPC V2 `line_number`) agrees on 8,809 of 8,820 text lines. The other 11 lines are five one-word line-break differences (pages 27, 177, 254, 400, 443) plus a spelling-only difference on page 223.
- **Tie-break on those five:** each disputed word was placed both ways with the KFGQPC QCF V2 page fonts, whose glyphs are cut to fill their printed line. Full lines on those pages measure 609–628 px. On pages 27, 177, 400 and 443, QUL's placement gives 619–635 px and quran.com's gives 530–565 or 692–737, so QUL matches the print. On page 254 (13:37), QCF draws `بَعْدَمَا` as one glyph, so neither whole-word placement fits (646/592 vs 584/655 px). That points to QUL's split, `بَعْدَ` ending line 6 and `مَا` opening line 7.
- **Centered lines:** on page 604, the QCF V2 glyph widths show the same four short lines that QUL marks centered.

In QUL's layout, eighteen surah headers sit on the last line of the page before their first āyah (not checked against print): surahs 4, 10, 22, 23, 24, 26, 27, 32, 33, 37, 38, 45, 47, 53, 60, 64, 65 and 80. `startPage` is the page of āyah 1.

## Qari recordings (not in this repository)

"Hear a qari" plays recordings that the app downloads when the reader asks (`src/qari/`). No recording and no timing is in this repository or in the app bundle.

| Data | Source | Terms |
| --- | --- | --- |
| Recordings, one MP3 per āyah | Quran Foundation: `verses.quran.foundation` and `mirrors.quranicaudio.com`, at the address its API gives | [Quran Foundation Developer Terms](https://api-docs.quran.foundation/legal/developer-terms/), updated 2026-11-20 |
| Word timings | The same API, `/recitations/{id}/by_ayah/{surah}:{ayah}?fields=segments` ([format](https://api-docs.quran.foundation/docs/api/field-reference/#ayah-word-timings)) | Same terms. Built on [quran-align](https://github.com/cpfair/quran-align) by Collin Fair, CC BY 4.0, with corrections by Quran Foundation |

What those terms ask, and what the app does (read 2026-12-24):

- **Credit Quran Foundation and the reciter.** The sheet names both each time, and the About screen credits Quran Foundation and quran-align.
- **Keep recordings no longer than a week,** unless they are kept up to date through its Content Sync service, which this app doesn't use. The app never plays one older than 7 days, and deletes it the next time it opens or comes back to the front.
- **Don't redistribute the content or raw API data,** a public repository included. That is why the timings are not bundled.
- **Rights in a recording belong to its rights holder.** The terms allow playing it inside an app, and nothing more.

**Reciters.** Each one's timings were compared with the app's words on all 6,236 āyāt (77,433 words) on 2026-12-24, with `spanOf` from `src/qari/timing.ts`:

| Reciter (API id) | Words played alone | With neighbouring words | Whole āyah instead | Āyāt played whole |
| --- | --- | --- | --- | --- |
| Mahmoud Khalil Al-Husary (6) | 77,059 | 125 | 249 | 15 |
| Al-Husary, teaching pace (12) | 76,797 | 200 | 436 | 21 |
| Mohamed Siddiq Al-Minshawi (9) | 76,810 | 211 | 412 | 27 |
| Abdul Basit Abdus Samad (2) | 76,651 | 259 | 523 | 31 |
| Mishary Rashid Al-Afasy (7) | 76,993 | 249 | 191 | 13 |

A word plays with its neighbours when one timing covers several words or lasts under 120 ms. The whole āyah plays when the timings don't cover exactly the app's words in order. For every reciter that includes 2:181, 8:6 and 13:37, where the timings count `بَعْدَ مَا` as one word and the app as two.

**Do the timings point at the right sound?** Checked on 8 āyāt per reciter (1:1, 18:10, 37:130, 55:13, 67:3, 78:14, 97:1, 112:2) by decoding the recordings with the app's own model: each of the 290 words is said within the part the app plays. Two things came out of it:

- The last word of an āyah is often timed to end too soon: in 12 of 160 āyāt the reciter was still going more than 120 ms later, by up to 2.1 s. So that word plays until the recording goes quiet (`soundEnd` in `src/qari/timing.ts`).
- When a reciter goes back and repeats a phrase, the word before the repeat is timed until the repeat is over (18:10 by Al-Afasy, word 11). It plays with the repeated phrase, and nothing on the sheet says so.

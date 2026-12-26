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

## Tajweed colours

`tajweed.json` says which letters of the words above take which rule's colour. `tools/build-tajweed.mjs` writes it (`npm run build:tajweed`) from the bundled word text alone: the Madina print spells the rules out (a madda over a lengthened vowel, no sukun on a noon or a meem that hides or merges, a small meem for iqlab, open tanwin before a letter that changes it), and `tools/tajweed-rules.mjs` reads them. The build stops on a spelling the rules don't cover.

One string per āyah, its words separated by spaces. A word is a run of three-character spans: the rule, where it starts in the word and its length in UTF-16 units, both in base 36. `h04` colours the first four units as heavy.

| Rule | Letters |
| --- | --- |
| `l` | Madd lazim, 6 counts, and the lengthened opening letters |
| `w` | Madd muttasil, 4 or 5 |
| `j` | Madd munfasil, 4 or 5; ʿarid and leen at the end of an āyah, 2, 4 or 6 |
| `g` | Ghunna: doubled noon and meem, ikhfa, iqlab, the letter that carries an idgham with ghunna, the shafawi rules |
| `q` | Qalqala, also on the letter an āyah ends on |
| `h` | خ ص ض غ ط ق ظ, the heavy ra, the heavy lam of ٱللَّه |
| `s` | Written, not read: hamzat al-wasl, a merged letter, a letter under the small circle, the waw of ٱلصَّلَوٰةَ |

Riwāya: Hafs ʿan ʿAsim, by al-Shatibiyya. The reader reads on inside an āyah and stops at its end. A natural madd of 2 counts takes no colour.

`npm run verify:quran` compares the result with the SDK's `ref-v6-45.json` (made with [quran-transcript](https://github.com/obadx/quran-transcript), MIT). `node tools/verify-tajweed.mjs <folder>` also compares it, letter by letter, with [cpfair/quran-tajweed](https://github.com/cpfair/quran-tajweed) (CC BY 4.0, commit `496f71c`), which is not bundled. Both list every difference and its reason, and fail on any other.

**Android fonts.** `assets/fonts/TilawaTajweed-Light.ttf` and `-Dark.ttf` are `DigitalKhatt-NewMadina.ttf` at its regular weight, cut down to the Mushaf's glyphs, with coloured copies of the letters (SIL OFL 1.1, as the original). `tools/build-tajweed-font.py` builds them and shapes every coloured word with HarfBuzz, plain in the app's font and coloured in the new one: the fonts are written only if each glyph lands in the same place.

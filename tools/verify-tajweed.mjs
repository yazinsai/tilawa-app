#!/usr/bin/env node
// Checks assets/quran/tajweed.json: that the rules in tajweed-rules.mjs still give it, and that they agree with sources
// made without them.
//
//  1. The installed SDK's phonetic reference (ref-v6-45.json, made with quran-transcript, MIT): which sounds each word
//     has and how each is held. `npm run verify:quran` runs this.
//  2. cpfair/quran-tajweed (CC BY 4.0), letter by letter, when given a folder that holds its
//     output/tajweed.hafs.uthmani-pause-sajdah.json and the quran-uthmani.txt its README links to:
//     node tools/verify-tajweed.mjs <folder>
//
// EXPLAINED lists every known difference. Any other count fails. SHOW=20 prints that many words of each difference.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { colourAyah, lettersOf, packAyah } from "./tajweed-rules.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const { ayahs } = read("assets/quran/quran.json");
const ref = read("node_modules/@tilawa/core/assets/ref-v6-45.json");
const show = Number(process.env.SHOW ?? 0);

/** "rule": [only here, only there, why]. */
const EXPLAINED = {
  "madd 6": [2, 0, "the ʿayn of 19:1 and 42:2, 4 or 6 counts, which the reference leaves out"],
  "madd joined": [1, 0, "هَآؤُمُ (69:19) is one word; the reference takes its ha for a vocative"],
  "madd apart": [0, 1, "the same word"],
  "madd at a stop": [0, 1, "82:19 ends on لِّلَّهِ, whose long alif isn't written"],
  "ghunna": [0, 14, "inside the names of the opening letters, which take the madd's colour"],
  "qalqala": [0, 7, "three opening letters, and the ط of بَسَطتَ, أَحَطتُ, فَرَّطتُ, فَرَّطتُمْ, merged into the ت with no echo"],
  "heavy ra": [0, 8, "the reference keeps the ra of six āyah ends heavy after a kasra or a yeh, and that of ٱضْطُرِرْتُمْ; فِرْقٍ (26:63) is read both ways"],
  "sounded letters": [7, 0, "four opening letters and two final yehs the reference drops, a yeh it writes long, and the eased hamza of 41:44"],
  "cpfair madd joined": [3, 51, "هَٰٓؤُلَآءِ and يَٰٓـَٔادَمُ are two words written as one (apart); تَبُوٓأَ, لَتَنُوٓأُ and ٱلسُّوٓأَىٰٓ are one (joined)"],
  "cpfair madd apart": [51, 3, "the same words"],
  "cpfair merged letter": [124, 5, "cpfair has no rule for a letter merged into its twin (قُل لَّا); it greys the lam of ٱللَّهُمَّ but not of ٱللَّه"],
  "cpfair silent letter": [62, 2, "cpfair leaves out the alif of أَنَا۠, silent when reading on; it takes the small seen of 2:245 and 7:69 for a silent letter"],
};
/** Words the two texts split or spell apart, so cpfair's letters can't be placed. */
const UNPAIRED = 7;

const tally = new Map();
const words = new Map();
function compare(rule, ours, theirs, where) {
  const t = tally.get(rule) ?? [0, 0, 0];
  t[0] += Math.min(ours, theirs);
  t[1] += Math.max(0, ours - theirs);
  t[2] += Math.max(0, theirs - ours);
  tally.set(rule, t);
  if (ours !== theirs) words.set(rule, [...(words.get(rule) ?? []), where]);
}

const errors = [];
const packed = read("assets/quran/tajweed.json");
ayahs.forEach((a, i) => packed[i] !== packAyah(a.words) && errors.push(`${a.s}:${a.a}: tajweed.json is out of date (npm run build:tajweed)`));

const MADDA = /\u0653/, SHADDA = /\u0651/, HAMZA = /[\u0654\u0655]/, SMALL_MEEM = /[\u06E2\u06ED]/, SMALL_NOON = /\u06E8/, CIRCLE = /[\u06DF\u06E0]/;
const VOWEL = /[\u064B-\u0650\u0652\u065C\u08F0-\u08F2]/, TANWIN = /[\u064B-\u064D\u08F0-\u08F2]/, OPEN_TANWIN = /[\u08F0-\u08F2]/;
const DAGGER = "\u0670";
const HIDES = "تثجدذزسشصضطظفقك", MERGES = "يومنلر";
const spansOf = ayahs.map((a) => colourAyah(a.words));
const codeAt = (spans, i) => spans.find(([b, e]) => b <= i && i < e)?.[2] ?? "";
const firstLetter = (a, w) => lettersOf(a.words[w] ?? "")[0]?.ch ?? "";

// 1. The phonetic reference, word by word: how many letters take each rule, and which consonants are left to sound.
const PLAIN = { ɫ: "ل", ʀ: "ر", ŋ: "ن", ɱ: "م", Q: "ق", T: "ط", B: "ب", J: "ج", D: "د" };

/** The consonants a word sounds once its silent letters are taken out. */
function consonants(a, w, spans) {
  const letters = lettersOf(a.words[w]);
  const final = w === a.words.length - 1;
  let out = w === 0 && letters[0].ch === "ٱ" ? "ء" : "";
  letters.forEach((l, i) => {
    if (l.ch === "ل" && !l.marks && letters[i + 1]?.ch === "ل") return; // the Name: one doubled lam
    const hamza = HAMZA.test(l.marks) || l.ch === "ء";
    if (codeAt(spans, l.at) === "s" || (!hamza && `${DAGGER}\u06E5\u06E6\u08F3ٱى`.includes(l.ch))) return;
    if (hamza) out += "ء";
    else if (l.ch === "ـ") out += SMALL_NOON.test(l.marks) ? "ن" : VOWEL.test(l.marks) ? "ي" : "";
    else if (l.ch === "ا" || ("وي".includes(l.ch) && !VOWEL.test(l.marks) && !SHADDA.test(l.marks))) return;
    else if (l.ch === "ة") out += final ? "ه" : "ت";
    else out += l.ch === "ص" && l.marks.includes("\u06DC") ? "س" : l.ch;
    if (SMALL_MEEM.test(l.marks)) out = VOWEL.test(l.marks) ? out + (final ? "" : "م") : `${out.slice(0, -1)}م`;
    else if (TANWIN.test(l.marks) && !final && !(OPEN_TANWIN.test(l.marks) && MERGES.includes(firstLetter(a, w + 1)))) out += "ن";
  });
  return out;
}

const count = (s, set) => [...s].filter((x) => set.includes(x)).length;
ayahs.forEach((a, ai) => {
  a.words.forEach((word, w) => {
    const at = `${a.s}:${a.a}:${w + 1} ${word}`;
    const [, sounds, , nasal = "", madd = "", , , waqf, , atStop = 0] = ref.dict[ref.packedAyahs[ai][2][w]];
    const final = w === a.words.length - 1;
    const spans = spansOf[ai][w];
    const letters = lettersOf(word);
    const n = (rule, test = () => true) => letters.filter((l) => codeAt(spans, l.at) === rule && test(l)).length;
    const sounded = final && waqf ? waqf[0] : sounds;
    compare("madd 6", n("l"), count(madd, "4"), at);
    compare("madd joined", n("w", (l) => l.ch !== "ى"), count(madd, "3") || Number(final && atStop === 7), at);
    compare("madd apart", n("j", (l) => MADDA.test(l.marks)), count(madd, "2"), at);
    if (final) compare("madd at a stop", n("j", (l) => !MADDA.test(l.marks) && l.ch !== "ى"), Number(atStop === 5 || atStop === 6), at);
    // A letter's own ghunna, and that of a sign over it: a tanwin that hides, a small meem, the small noon of 21:88.
    const signs = letters.filter((l) => !final && codeAt(spans, l.end - 1) === "g" && VOWEL.test(l.marks) && (SMALL_MEEM.test(l.marks) || (OPEN_TANWIN.test(l.marks) && HIDES.includes(firstLetter(a, w + 1)))));
    compare("ghunna", n("g") + signs.length + letters.filter((l) => SMALL_NOON.test(l.marks) && codeAt(spans, l.end - 1) === "g").length, count(nasal, "1"), at);
    compare("heavy ra", n("h", (l) => l.ch === "ر"), count(sounded, "ʀ"), at);
    compare("heavy lam of the Name", n("h", (l) => l.ch === "ل"), count(sounded, "ɫ"), at);
    compare("qalqala", n("q"), count(sounded, "QTBJD"), at);
    const mine = consonants(a, w, spans);
    const theirs = [...sounded].map((x) => PLAIN[x] ?? x).filter((x) => !"aiuāīū§".includes(x)).join("");
    // The opening letters are read by name (الٓمٓ: alif lam meem): their silent letters are not in question.
    const opening = n("l") && w === 0 && letters.every((l) => !VOWEL.test(l.marks)) && letters.length > 1;
    if (!opening) compare("sounded letters", 1, Number(mine === theirs), `${at} (${mine} / ${theirs})`);
  });
});

// 2. cpfair/quran-tajweed. It marks characters of a 2017 Tanzil text: the two texts are paired letter by letter.
let unpaired = 0;
if (process.argv[2]) {
  const RULE = {
    madd_6: "madd 6", madd_muttasil: "madd joined", madd_munfasil: "madd apart", madd_246: "madd at a stop", qalqalah: "qalqala",
    ghunnah: "ghunna", ikhfa: "ghunna", ikhfa_shafawi: "ghunna", iqlab: "ghunna", idghaam_ghunnah: "merged with ghunna", idghaam_shafawi: "merged with ghunna",
    idghaam_no_ghunnah: "merged letter", idghaam_mutajanisayn: "merged letter", idghaam_mutaqaribayn: "merged letter", lam_shamsiyyah: "merged letter",
    hamzat_wasl: "silent hamzat al-wasl", silent: "silent letter",
  };
  const lines = readFileSync(join(process.argv[2], "quran-uthmani.txt"), "utf8").split("\n").filter((x) => /^\d/.test(x)).map((x) => x.trim().split("|"));
  const text = new Map(lines.map(([s, a, t]) => [`${s}:${a}`, t]));
  const notes = new Map(JSON.parse(readFileSync(join(process.argv[2], "tajweed.hafs.uthmani-pause-sajdah.json"), "utf8")).map((x) => [`${x.surah}:${x.ayah}`, x.annotations]));
  const plain = (l) => (l.ch === "ـ" ? (l.marks.includes("\u06E7") ? "\u06E6" : "ء") : ({ أ: "ا", إ: "ا", ؤ: "و", ئ: "ي", ى: "ي" })[l.ch] ?? l.ch);
  const lettersIn = (word) => lettersOf(word).filter((l) => l.ch !== "ـ" || l.marks);
  const unread = (l) => /[اى]/.test(l.ch) && !VOWEL.test(l.marks);

  ayahs.forEach((a, ai) => {
    const theirs = [...text.get(`${a.s}:${a.a}`).matchAll(/\S+/g)].map((m) => ({ from: m.index, letters: lettersIn(m[0]) })).filter((x) => x.letters.length);
    if (theirs.length === a.words.length + 4) theirs.splice(0, 4); // the basmala, written before the first āyah
    if (theirs.length !== a.words.length) return void unpaired++;
    a.words.forEach((word, w) => {
      const mine = lettersIn(word);
      const { from, letters } = theirs[w];
      if (mine.map(plain).join("") !== letters.map(plain).join("")) return void unpaired++;
      const spans = spansOf[ai][w];
      const next = firstLetter(a, w + 1);
      const last = w === a.words.length - 1;
      const before = w > 0 ? lettersOf(a.words[w - 1]).filter((l) => l.marks.includes("\u06DF") === false && !unread(l)).pop() : null;
      const here = new Set(), there = new Set();
      mine.forEach((l, i) => {
        const code = codeAt(spans, l.at);
        const add = (rule) => here.add(`${rule}@${i}`);
        const long = MADDA.test(l.marks) || (l.ch === "ى" && mine[i + 1]?.ch === DAGGER);
        const seated = l.ch === DAGGER && mine[i - 1]?.ch === "ى" && codeAt(spans, mine[i - 1].at) === code; // ىٰٓ counts once
        if (code === "l") add("madd 6");
        if (code === "w" && !seated) add("madd joined");
        if (code === "j" && !seated) add(long ? "madd apart" : "madd at a stop");
        if (code === "q") add("qalqala");
        // Ghunna brought by the word before is counted there, where cpfair starts it.
        const carried = i === 0 && !!before && ((/[نم]/.test(before.ch) && !VOWEL.test(before.marks)) || OPEN_TANWIN.test(before.marks));
        if (code === "g" ? !carried : l.marks && codeAt(spans, l.end - 1) === "g") add("ghunna");
        const ends = !last && mine.slice(i + 1).every((x) => /[اى]/.test(x.ch));
        if (ends && (OPEN_TANWIN.test(l.marks) || (code === "s" && "نم".includes(l.ch))) && "يومن".includes(next)) add("merged with ghunna");
        else if (ends && OPEN_TANWIN.test(l.marks) && "لر".includes(next)) add("merged letter");
        else if (code === "s") add(l.ch === "ٱ" ? "silent hamzat al-wasl" : CIRCLE.test(l.marks) || mine[i + 1]?.ch === DAGGER ? "silent letter" : "merged letter");
      });
      for (const { rule, start } of notes.get(`${a.s}:${a.a}`)) {
        const i = letters.findIndex((l) => from + l.at <= start && start < from + l.end);
        if (i >= 0 && RULE[rule]) there.add(`${RULE[rule]}@${i}`);
      }
      for (const k of new Set([...here, ...there])) compare(`cpfair ${k.split("@")[0]}`, Number(here.has(k)), Number(there.has(k)), `${a.s}:${a.a}:${w + 1} ${word}`);
    });
  });
  if (unpaired !== UNPAIRED) errors.push(`${unpaired} words or āyahs of cpfair's text not paired, expected ${UNPAIRED}`);
}

console.log("verify-tajweed:                    same  only here  only there");
for (const [rule, [both, ours, theirs]] of tally) {
  const [x, y, why] = EXPLAINED[rule] ?? [0, 0, ""];
  if (ours !== x || theirs !== y) errors.push(`${rule}: ${ours} only here and ${theirs} only there, expected ${x} and ${y}`);
  console.log(`  ${rule.padEnd(28)} ${String(both).padStart(8)} ${String(ours).padStart(10)} ${String(theirs).padStart(11)}  ${why}`);
  if (show && words.has(rule)) console.log(`      ${words.get(rule).slice(0, show).join(" · ")}`);
}
if (errors.length) {
  console.error(`verify-tajweed: FAILED\n  ${errors.slice(0, 40).join("\n  ")}`);
  process.exit(1);
}
console.log(`verify-tajweed: ok, ${ayahs.length} ayahs`);

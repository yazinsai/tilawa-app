#!/usr/bin/env node
// Writes assets/quran/tajweed.json: which letters of the bundled Mushaf text take which tajweed colour.
// `npm run build:tajweed`, after any change to quran.json or tools/tajweed-rules.mjs. `npm run verify:quran` checks it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packAyah } from "./tajweed-rules.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { ayahs } = JSON.parse(readFileSync(join(ROOT, "assets/quran/quran.json"), "utf8"));
const odd = [];
const packed = ayahs.map((a) => packAyah(a.words, (why, l) => odd.push(`${a.s}:${a.a} word ${l.w + 1}: ${why}`)));
if (odd.length) {
  console.error(`build-tajweed: spelling the rules do not cover\n  ${odd.slice(0, 20).join("\n  ")}`);
  process.exit(1);
}
const out = join(ROOT, "assets/quran/tajweed.json");
writeFileSync(out, JSON.stringify(packed));
console.log(`build-tajweed: ${packed.length} ayahs, ${packed.join("").match(/[a-z]../g).length} coloured spans, ${(readFileSync(out).length / 1024).toFixed(0)} KB`);

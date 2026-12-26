// The tajweed rules of Hafs ʿan ʿAsim (al-Shatibiyya), read off the spelling of the bundled Mushaf text
// (assets/quran/quran.json). The Madina print writes most rules out: a madda over a long vowel, a noon or meem left
// without a sukun when it hides or merges, a small meem for iqlab, open tanwin before a letter that changes it.
//
// A reader is taken to stop at the end of each āyah and to read on inside it, as printed colour-coded Mushafs do.

/** One letter code per rule in tajweed.json, in the order the reader's legend lists them. */
export const RULES = {
  l: "lazim", // madd of 6 counts
  w: "wajib", // muttasil: 4 or 5
  j: "jaiz", // munfasil: 4 or 5; ʿarid and leen at the end of an āyah: 2, 4 or 6
  g: "ghunna", // doubled noon and meem, ikhfa, iqlab, idgham with ghunna, the shafawi rules
  q: "qalqala",
  h: "heavy", // خ ص ض غ ط ق ظ, the heavy ra, the heavy lam of Allah
  s: "silent", // written, not read: hamzat al-wasl, a merged letter, an alif under the small circle
};

const FATHA = "\u064E", DAMMA = "\u064F", KASRA = "\u0650", SHADDA = "\u0651", SUKUN = "\u0652", MADDA = "\u0653";
const FATHATAN = "\u064B\u08F0", DAMMATAN = "\u064C\u08F1", KASRATAN = "\u064D\u08F2";
const OPEN_TANWIN = "\u08F0\u08F1\u08F2";
const TANWIN = FATHATAN + DAMMATAN + KASRATAN;
const VOWELS = FATHA + DAMMA + KASRA + TANWIN + "\u065C"; // U+065C: the imala of 11:41
const HAMZAS = "\u0654\u0655"; // above and below their seat
const SMALL_MEEM = "\u06E2\u06ED";
const ALWAYS_SILENT = "\u06DF", SILENT_READING_ON = "\u06E0";
/** Pause signs and the seen of a sakta: signs of the line, not of the letter they stand over. */
const PAUSE = "\u06D6\u06D7\u06D8\u06DA\u06DB\u06DC\u034F";
const READ_AS_SEEN = "\u06DC"; // a small seen over the saad of 2:245 and 7:69
const WASLA = "ٱ", DAGGER = "\u0670", SMALL_WAW = "\u06E5", SMALL_YEH = "\u06E6", SMALL_WAW_ABOVE = "\u08F3";
/** Written above the line, but letters of their own: long vowels. */
const SMALL_LETTERS = DAGGER + SMALL_WAW + SMALL_YEH + SMALL_WAW_ABOVE;
const SMALL_YEH_ABOVE = "\u06E7", SMALL_NOON_ABOVE = "\u06E8"; // on a tatweel

const IKHFA = "تثجدذزسشصضطظفقك";
const QALQALA = "قطبجد";
const HEAVY = "خصضغطقظ";
const isMark = (ch) => !SMALL_LETTERS.includes(ch) && /\p{Mn}/u.test(ch);

/** A word's letters, each with the signs written on it: `at` is where it starts in the word, `end` past its last sign. */
export function lettersOf(word, w = 0) {
  const out = [];
  let at = 0;
  for (const ch of word) {
    if (isMark(ch)) {
      const l = out[out.length - 1];
      l.marks += ch;
      if (!PAUSE.includes(ch)) l.end = at + ch.length;
    } else if (ch !== "۞" && ch !== "۩") out.push({ w, at, end: at + ch.length, ch, marks: "" });
    at += ch.length;
  }
  return out;
}

const any = (l, set) => !!l && [...set].some((m) => l.marks.includes(m));
const isHamza = (l) => l.ch === "ء" || any(l, HAMZAS);
/** No vowel, sukun or shadda: a long vowel, a letter of the openings, or one that hides or merges. */
const isBare = (l) => !any(l, VOWELS + SUKUN + SHADDA);
const opensUp = (l) => any(l, FATHA + DAMMA + FATHATAN + DAMMATAN);

/** A long vowel: an alif, waw or yeh drawing out the vowel before it, however it is written. */
function isLong(l, prev) {
  if (!l || isHamza(l) || any(l, ALWAYS_SILENT + SILENT_READING_ON)) return false;
  if (SMALL_LETTERS.includes(l.ch) || l.marks.includes(SMALL_YEH_ABOVE)) return isBare(l);
  if (!isBare(l)) return false;
  if (l.ch === "ا") return any(prev, FATHA);
  if (l.ch === "و") return any(prev, DAMMA);
  if (l.ch === "ي" || l.ch === "ى") return any(prev, KASRA);
  return false;
}

const isOpening = (letters) => letters.some((l) => l.marks.includes(MADDA) && !"اويى".includes(l.ch) && !SMALL_LETTERS.includes(l.ch));
/** The openings (الٓمٓ) without a madda over a consonant: طه (20:1) and الٓر's like are told by position instead. */
const BARE_OPENINGS = new Set(["طه"]);

/** 89:4: the ra may be read either way at a stop; light is the better known, for the yeh dropped after it. */
const LIGHT_AT_STOP = "يَسْرِ";

/** Vocative يا and the ها of هؤلاء are words of their own written together with the next: their madd is munfasil. */
const isCalling = (letters, i) => letters[i].ch === DAGGER && "يه".includes(letters[i - 1]?.ch) && letters.slice(0, i - 1).every((l) => "وفا".includes(l.ch)); // وهؤلاء, فيأيها, أهؤلاء

/**
 * The coloured spans of an āyah: for each word, `[start, end, rule code]` by UTF-16 offset, in order and not
 * overlapping. `odd` hears of any spelling the rules did not expect.
 */
export function colourAyah(words, odd = () => {}) {
  const byWord = words.map(lettersOf);
  const all = byWord.flat();
  const codes = words.map((w) => Array(w.length).fill(""));
  /** The first rule to claim a character keeps it: a heavy ra stays heavy under a tanwin that hides. */
  const set = (l, rule, at = l.at, end = l.end) => {
    for (let i = at; i < end; i++) codes[l.w][i] ||= rule;
  };
  const tanwinAt = (l) => l.at + l.ch.length + [...l.marks].findIndex((m) => TANWIN.includes(m));
  const opening = byWord.map((ls, i) => isOpening(ls) || BARE_OPENINGS.has(words[i]));

  // Where a reader who stops at the end of the āyah ends: the last letter sounded, and the one before it.
  const tail = byWord[byWord.length - 1].filter((l) => !l.marks.includes(ALWAYS_SILENT));
  let last = tail.length - 1;
  const longEnd = isLong(tail[last], tail[last - 1]) && !(SMALL_WAW + SMALL_YEH).includes(tail[last].ch);
  if ((SMALL_WAW + SMALL_YEH).includes(tail[last].ch) && tail[last - 1].ch === "ه") last--; // the haa's vowel goes at a stop
  const iwad = any(tail[last - 1], FATHATAN) || any(tail[last], FATHATAN) && tail[last].ch !== "ة"; // read as a long alif
  const stops = opening[opening.length - 1] || longEnd || iwad || any(tail[last], SILENT_READING_ON) ? null : tail[last];
  const beforeStop = stops ? tail[last - 1] : undefined;

  // Madd: the madda says that a long vowel is lengthened; what follows says why.
  all.forEach((l) => {
    if (!l.marks.includes(MADDA)) return;
    const ls = byWord[l.w];
    const i = ls.indexOf(l);
    const lengthen = (rule) => {
      if (l.ch === DAGGER && ls[i - 1].ch === "ى") set(ls[i - 1], rule); // ىٰٓ is one long alif: the yeh is its seat
      set(l, rule);
    };
    if (opening[l.w]) return lengthen("l");
    const next = ls.slice(i + 1).find((n) => !n.marks.includes(ALWAYS_SILENT));
    if (!next) {
      const after = byWord[l.w + 1]?.[0];
      if (!after) return; // the hamza opens the next āyah: at a stop the vowel keeps its 2 counts
      if (!isHamza(after)) odd("madda at the end of a word with no hamza after it", l);
      lengthen("j");
    } else if (isHamza(next) && !any(next, SUKUN)) lengthen(isCalling(ls, i) ? "j" : "w");
    else if (any(next, SHADDA + SUKUN) || isBare(next)) lengthen("l");
    else odd("madda before a plain letter", l);
  });
  if (beforeStop && !beforeStop.marks.includes(MADDA)) {
    const before = tail[last - 2];
    const leen = "ويى".includes(beforeStop.ch) && any(beforeStop, SUKUN) && !isHamza(beforeStop) && any(before, FATHA);
    if (isLong(beforeStop, before) || leen) set(beforeStop, "j");
  }

  all.forEach((l, i) => {
    if (opening[l.w]) return;
    const next = all[i + 1];
    const final = l.w === words.length - 1 && !byWord[l.w].slice(byWord[l.w].indexOf(l) + 1).some((n) => n.ch !== "ا" && n.ch !== "ى");
    // Ghunna. The doubled letter that opens an āyah is doubled only by reading on from the āyah before.
    if ("نم".includes(l.ch) && l.marks.includes(SHADDA) && i > 0) set(l, "g");
    if (l.marks.includes(SMALL_NOON_ABOVE)) set(l, "g", l.end - 1); // 21:88: a hidden noon the skeleton leaves out
    if (any(l, SMALL_MEEM) && !final) {
      if (l.ch === "ن" && !any(l, VOWELS)) set(l, "g");
      else set(l, "g", l.at + l.ch.length + [...l.marks].findIndex((m) => SMALL_MEEM.includes(m)), l.end);
      if (next?.ch !== "ب" && all[i + 2]?.ch !== "ب") odd("iqlab with no ba after it", l);
    } else if (l.ch === "ن" && isBare(l)) {
      if (!next) odd("bare noon at the end", l);
      else if (IKHFA.includes(next.ch)) set(l, "g");
      else if ("يومن".includes(next.ch) && next.w !== l.w) (set(l, "s"), set(next, "g"));
      else if ("لر".includes(next.ch)) set(l, "s");
      else odd("bare noon", l);
    } else if (any(l, TANWIN) && !final) {
      const n = byWord[l.w + 1][0];
      const open = any(l, OPEN_TANWIN);
      if (open !== (IKHFA + "يومنلر").includes(n.ch)) odd("tanwin written the other way", l);
      if (IKHFA.includes(n.ch)) set(l, "g", tanwinAt(l), tanwinAt(l) + 1);
      else if ("يومن".includes(n.ch)) set(n, "g");
    }
    if (l.ch === "م" && isBare(l)) {
      if (next?.ch === "ب") set(l, "g");
      else if (next && next.ch !== "م") odd("bare meem", l);
    }
    // Silent.
    if (l.ch === WASLA && i > 0) set(l, "s");
    if (l.marks.includes(ALWAYS_SILENT) || (l.marks.includes(SILENT_READING_ON) && l !== tail[tail.length - 1])) set(l, "s");
    if (isBare(l) && !isHamza(l) && !"اويىـ".includes(l.ch) && l.ch !== WASLA && !SMALL_LETTERS.includes(l.ch)) {
      const name = l.ch === "ل" && next?.w === l.w && isAllah(next, i + 1); // the two lams of the Name are left as one
      if (next?.marks.includes(SHADDA)) {
        if (!name) set(l, "s");
      } else if (!"نمط".includes(l.ch) && l !== stops) odd("bare letter", l);
    }
    if (l.ch === "و" && isBare(l) && next?.ch === DAGGER && next.w === l.w) set(l, "s"); // ٱلصَّلَوٰةَ: the seat of an alif
    // Qalqala.
    if (QALQALA.includes(l.ch) && (l.marks.includes(SUKUN) || l === stops)) set(l, "q");
  });

  // Heavy letters.
  all.forEach((l, i) => {
    if (HEAVY.includes(l.ch) && !l.marks.includes(READ_AS_SEEN)) return set(l, "h");
    if (l.ch === "ر" && heavyRa(l, i)) set(l, "h");
    if (isAllah(l, i) && heavyBefore(i - 2)) set(l, "h");
  });

  /** The doubled lam of ٱللَّه and ٱللَّهُمَّ, not of ٱللَّهْو or ٱللَّهَب. */
  function isAllah(l, i) {
    const [a, lam] = [all[i - 2], all[i - 1]];
    const rest = byWord[l.w].slice(byWord[l.w].indexOf(l) + 1);
    return l.ch === "ل" && l.marks.includes(SHADDA) && lam?.ch === "ل" && isBare(lam) && (a?.ch === WASLA || a?.marks.includes(MADDA)) && rest[0]?.ch === "ه" && !any(rest[0], SUKUN) && (rest.length === 1 || rest[1].ch === "م");
  }

  /** The vowel read before a hamzat al-wasl is a fatha or a damma (or there is none: ٱللَّه then starts on a fatha). */
  function heavyBefore(i) {
    let k = i - 1;
    while (k >= 0 && any(all[k], ALWAYS_SILENT + SILENT_READING_ON)) k--;
    if (k < 0) return true;
    const p = all[k];
    if (any(p, TANWIN) || ("اى".includes(p.ch) && any(all[k - 1], FATHATAN))) return false; // the noon of tanwin takes a kasra
    if (any(p, KASRA)) return false;
    if (opensUp(p)) return true;
    if (p.ch === SMALL_YEH || p.ch === "ي") return false;
    if (p.ch === "ى") return any(all[k - 1], FATHA) || all[k + 1]?.ch === DAGGER;
    return true; // an alif, a waw, a dagger alif
  }

  function heavyRa(l, i) {
    if (opening[l.w]) return true; // الٓر: رَا
    const p = all[i - 1];
    if (l === stops) {
      if (words[l.w] === LIGHT_AT_STOP) return false;
      // Read with a sukun: the letter before it decides, or the one before that when it is still too.
      let k = i - 1;
      while (k > 0 && !any(all[k], FATHA + DAMMA + KASRA) && !isLong(all[k], all[k - 1]) && !("ي".includes(all[k].ch) && any(all[k], SUKUN))) k--;
      const v = all[k];
      if ("ي".includes(v.ch) && any(v, SUKUN)) return false;
      if (any(v, KASRA)) return false;
      if (isLong(v, all[k - 1])) return !"يى\u06E6".includes(v.ch);
      return true;
    }
    if (opensUp(l)) return true;
    if (any(l, KASRA + KASRATAN + "\u065C")) return false;
    // Still: heavy after a fatha or a damma, and after a kasra that is not its own or comes before a heavy letter.
    if (!p || p.ch === WASLA) return true;
    if (any(p, KASRA)) {
      const n = all[i + 1];
      return p.w !== l.w || (!!n && n.w === l.w && HEAVY.includes(n.ch) && !any(n, KASRA + KASRATAN));
    }
    return any(p, FATHA + DAMMA);
  }

  return codes.map((word) => {
    const out = [];
    word.forEach((r, at) => {
      const p = out[out.length - 1];
      if (r && p?.[1] === at && p[2] === r) p[1]++;
      else if (r) out.push([at, at + 1, r]);
    });
    return out;
  });
}

/**
 * An āyah as tajweed.json stores it: its words separated by spaces, each a run of three-character spans: the rule's code
 * (`RULES`), where it starts in the word and how many UTF-16 units it takes, both in base 36. An uncoloured word is empty.
 */
export const packAyah = (words, odd) =>
  colourAyah(words, odd)
    .map((spans) => spans.map(([at, end, rule]) => rule + at.toString(36) + (end - at).toString(36)).join(""))
    .join(" ");

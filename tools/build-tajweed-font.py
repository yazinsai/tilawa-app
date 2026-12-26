#!/usr/bin/env python3
"""Builds the coloured Mushaf fonts Android uses for tajweed colours (assets/fonts/TilawaTajweed-{Light,Dark}.ttf).

iOS shapes a word across a change of colour, so nested <Text> is enough there. Android shapes each colour on its own:
letters come apart and marks move. These fonts keep a coloured word one run of one text. The reader puts an invisible
character after each coloured letter (COLOURS below, `tajweedText` in src/reader/tajweed.ts); once the font has shaped
the word, a last substitution swaps the letter's glyphs for copies that draw the same outline in the rule's colour (COLR).
The copies carry the same metrics, marks and joins, so the word is shaped as it is without colours.

Every coloured word of the Mushaf is shaped with HarfBuzz both ways, plain in the app's font and coloured in the new one:
the same glyphs must land in the same places, each in its colour. The fonts are only written if all of them do.

    pip install fonttools uharfbuzz && python3 tools/build-tajweed-font.py

Needs assets/quran/tajweed.json (npm run build:tajweed). Colours come from src/reader/tajweed-palette.json.
"""
import hashlib
import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools import subset
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "assets/fonts/DigitalKhatt-NewMadina.ttf"
RULES = "lwjgqhs"
# Invisible, ignored by joining, by the bidi algorithm and by HarfBuzz's matching: they leave the word as it was.
COLOURS = dict(zip(RULES, "\u2061\u2062\u2063\u2064\u206A\u206B\u206C"))
# Colours only the sign before it: a tanwin or a small meem, whose letter has another colour or none.
SIGN = "\u206D"
SIGN_RULE = "g"
TRIGGERS = {**{r: f"colour.{r}" for r in RULES}, "sign": "colour.sign"}
SMALL_LETTERS = "\u0670\u06E5\u06E6\u08F3"  # written above the line, but letters of their own


def is_mark(ch):
    return "\u064B" <= ch <= "\u065F" or "\u06D6" <= ch <= "\u06E4" or ch in "\u06E7\u06E8\u06EA\u06EB\u06EC\u06ED\u034F" or "\u08D3" <= ch <= "\u08FF" and ch != "\u08F3"


def coloured(word, spans):
    """The word with its colour characters, and the rule each of its own characters takes. Same as `tajweedText` in the app."""
    rule = [""] * len(word)
    for k in range(0, len(spans), 3):
        at, n = int(spans[k + 1], 36), int(spans[k + 2], 36)
        rule[at : at + n] = spans[k] * n
    out, base = "", ""
    for i, ch in enumerate(word):
        if not is_mark(ch):
            base = rule[i]
        out += ch
        last = i + 1 == len(word) or rule[i + 1] != rule[i] or not is_mark(word[i + 1])
        if rule[i] and last:
            out += COLOURS[rule[i]] if base == rule[i] else SIGN
    return out, rule


class Shaper:
    def __init__(self, path_or_bytes):
        data = path_or_bytes if isinstance(path_or_bytes, bytes) else Path(path_or_bytes).read_bytes()
        self.face = hb.Face(data)
        self.font = hb.Font(self.face)

    def __call__(self, text):
        buf = hb.Buffer()
        buf.cluster_level = hb.BufferClusterLevel.CHARACTERS
        buf.add_str(text)
        buf.direction, buf.script, buf.language = "rtl", "Arab", "ar"
        hb.shape(self.font, buf)
        x, out = 0, []
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            out.append((self.font.glyph_to_string(info.codepoint), info.cluster, x + pos.x_offset, pos.y_offset, pos.x_advance))
            x += pos.x_advance
        return out, x


def coverage(cov):
    return cov.glyphs if cov else []


def make_coverage(glyphs, order):
    cov = ot.Coverage()
    cov.glyphs = sorted(set(glyphs), key=lambda g: order[g])
    return cov


def by_coverage(st, order):
    """A contextual subtable that lists glyphs one by one (format 1), as one coverage-based subtable (format 3) per rule."""
    ext, st = st, getattr(st, "ExtSubTable", st)
    if type(st).__name__ != "ChainContextPos" or st.Format != 1:
        return [ext]
    out = []
    for g, rules in zip(st.Coverage.glyphs, st.ChainPosRuleSet):
        for r in rules.ChainPosRule if rules else []:
            part = ot.ChainContextPos()
            part.Format = 3
            for field, glyphs in {"Backtrack": r.Backtrack, "Input": [g, *r.Input], "LookAhead": r.LookAhead}.items():
                setattr(part, f"{field}Coverage", [make_coverage([x], order) for x in glyphs])
                setattr(part, f"{field}GlyphCount", len(glyphs))
            part.PosCount, part.PosLookupRecord = r.PosCount, r.PosLookupRecord
            holder = ot.ExtensionPos()
            holder.Format, holder.ExtensionLookupType, holder.ExtSubTable = 1, 8, part
            out.append(holder if ext is not st else part)
    return out


def with_copies(font, copies):
    """Gives every copy its original's place in GPOS and GDEF. `copies`: {glyph: [copy, ...]}."""
    order = font.getReverseGlyphMap(rebuild=True)

    def grow(cov, records=None):
        """Adds the copies to a coverage table and, alongside, to the records it indexes; both sorted by glyph id."""
        rows = []
        for i, g in enumerate(cov.glyphs):
            rows += [(name, records[i] if records is not None else None) for name in [g, *copies.get(g, [])]]
        rows.sort(key=lambda r: order[r[0]])
        cov.glyphs = [g for g, _ in rows]
        return [r for _, r in rows]

    def grow_classes(classdef):
        for g, c in list(classdef.classDefs.items()):
            for copy in copies.get(g, []):
                classdef.classDefs[copy] = c

    seen = set()
    for lookup in font["GPOS"].table.LookupList.Lookup:
        lookup.SubTable = [part for st in lookup.SubTable for part in by_coverage(st, order)]
        lookup.SubTableCount = len(lookup.SubTable)
        for st in lookup.SubTable:
            st = getattr(st, "ExtSubTable", st)
            if id(st) in seen:
                continue
            seen.add(id(st))
            kind = (type(st).__name__, getattr(st, "Format", None))
            if kind == ("SinglePos", 1):
                grow(st.Coverage)
            elif kind == ("SinglePos", 2):
                st.Value = grow(st.Coverage, st.Value)
                st.ValueCount = len(st.Value)
            elif kind == ("PairPos", 1):
                for pairs in st.PairSet:
                    rows = []
                    for r in pairs.PairValueRecord:
                        for name in [r.SecondGlyph, *copies.get(r.SecondGlyph, [])]:
                            twin = ot.PairValueRecord()
                            twin.SecondGlyph, twin.Value1, twin.Value2 = name, r.Value1, getattr(r, "Value2", None)
                            rows.append(twin)
                    pairs.PairValueRecord = sorted(rows, key=lambda r: order[r.SecondGlyph])
                    pairs.PairValueCount = len(rows)
                st.PairSet = grow(st.Coverage, st.PairSet)
                st.PairSetCount = len(st.PairSet)
            elif kind == ("CursivePos", 1):
                st.EntryExitRecord = grow(st.Coverage, st.EntryExitRecord)
                st.EntryExitCount = len(st.EntryExitRecord)
            elif kind == ("MarkBasePos", 1):
                st.MarkArray.MarkRecord = grow(st.MarkCoverage, st.MarkArray.MarkRecord)
                st.MarkArray.MarkCount = len(st.MarkArray.MarkRecord)
                st.BaseArray.BaseRecord = grow(st.BaseCoverage, st.BaseArray.BaseRecord)
                st.BaseArray.BaseCount = len(st.BaseArray.BaseRecord)
            elif kind == ("MarkMarkPos", 1):
                st.Mark1Array.MarkRecord = grow(st.Mark1Coverage, st.Mark1Array.MarkRecord)
                st.Mark1Array.MarkCount = len(st.Mark1Array.MarkRecord)
                st.Mark2Array.Mark2Record = grow(st.Mark2Coverage, st.Mark2Array.Mark2Record)
                st.Mark2Array.Mark2Count = len(st.Mark2Array.Mark2Record)
            elif kind == ("ChainContextPos", 3):
                for cov in [*st.BacktrackCoverage, *st.InputCoverage, *st.LookAheadCoverage]:
                    if id(cov) not in seen:
                        seen.add(id(cov))
                        grow(cov)
            else:
                sys.exit(f"build-tajweed-font: no way to copy a GPOS {kind}")
    gdef = font["GDEF"].table
    grow_classes(gdef.GlyphClassDef)
    if gdef.MarkAttachClassDef:
        grow_classes(gdef.MarkAttachClassDef)
    if getattr(gdef, "MarkGlyphSetsDef", None):
        for cov in gdef.MarkGlyphSetsDef.Coverage:
            if cov:
                grow(cov)


def reverse_chain(font, copy_of, ahead):
    """One subtable per rule: a glyph followed by one of `ahead[rule]` becomes its copy in that rule's colour."""
    order = font.getReverseGlyphMap()
    lookup = ot.Lookup()
    lookup.LookupType, lookup.LookupFlag, lookup.SubTable = 8, 0, []
    for rule, next_glyphs in ahead.items():
        pairs = sorted(((g, c) for (g, r), c in copy_of.items() if r == rule), key=lambda p: order[p[0]])
        if not pairs:
            continue
        st = ot.ReverseChainSingleSubst()
        st.Format = 1
        st.Coverage = make_coverage([g for g, _ in pairs], order)
        st.BacktrackGlyphCount, st.BacktrackCoverage = 0, []
        st.LookAheadGlyphCount, st.LookAheadCoverage = 1, [make_coverage(next_glyphs, order)]
        st.GlyphCount, st.Substitute = len(pairs), [c for _, c in pairs]
        lookup.SubTable.append(st)
    lookup.SubTableCount = len(lookup.SubTable)
    return lookup


def build(base, pairs, marks):
    """`pairs`: the (glyph, rule) copies to make. `marks`: the glyphs a letter's colour spreads over, up to the letter."""
    font = TTFont(base)
    triggers = TRIGGERS
    copy_of = {(g, r): f"{g}.{r}" for g, r in pairs}
    glyf, hmtx = font["glyf"], font["hmtx"]
    order = font.getGlyphOrder() + list(triggers.values()) + [copy_of[p] for p in pairs]
    for t in triggers.values():
        glyf.glyphs[t], hmtx.metrics[t] = Glyph(), (0, 0)
        glyf.glyphs[t].numberOfContours = 0
    for (g, r), copy in copy_of.items():
        # The outline too, for an Android too old to draw COLR: the letter in the text's own colour.
        twin = Glyph()
        if glyf[g].numberOfContours == 0:
            twin.numberOfContours = 0
        else:
            part = GlyphComponent()
            part.glyphName, part.x, part.y, part.flags = g, 0, 0, 0x4 | 0x200
            twin.numberOfContours, twin.components = -1, [part]
        glyf.glyphs[copy], hmtx.metrics[copy] = twin, hmtx.metrics[g]
    font.setGlyphOrder(order)
    glyf.glyphOrder = order
    copies = {}
    for (g, r), copy in copy_of.items():
        copies.setdefault(g, []).append(copy)
    with_copies(font, copies)
    classes = font["GDEF"].table.GlyphClassDef.classDefs
    for t in triggers.values():
        classes[t] = 3
    for table in font["cmap"].tables:
        if table.isUnicode():
            for r, ch in COLOURS.items():
                table.cmap[ord(ch)] = triggers[r]
            table.cmap[ord(SIGN)] = triggers["sign"]

    # After every other lookup: first letters, from the colour character back over the letter's signs, then lone signs.
    gsub = font["GSUB"].table
    letters = {r: [triggers[r], *(copy_of[(g, r)] for g in marks if (g, r) in copy_of)] for r in RULES}
    first = len(gsub.LookupList.Lookup)
    gsub.LookupList.Lookup += [reverse_chain(font, copy_of, letters), reverse_chain(font, copy_of, {SIGN_RULE: [triggers["sign"]]})]
    gsub.LookupList.LookupCount = len(gsub.LookupList.Lookup)
    for record in gsub.FeatureList.FeatureRecord:
        if record.FeatureTag == "rclt":
            record.Feature.LookupListIndex += [first, first + 1]
            record.Feature.LookupCount = len(record.Feature.LookupListIndex)

    used = [r for r in RULES if any(p[1] == r for p in pairs)]
    font["COLR"] = buildCOLR({copy: [(g, used.index(r))] for (g, r), copy in copy_of.items()}, version=0, glyphMap=font.getReverseGlyphMap())
    return font, copy_of, used


def dress(font, used, palette, name):
    """The colours and the name: all that tells the light font from the dark one."""
    font["CPAL"] = buildCPAL([[tuple(int(palette[r][i : i + 2], 16) / 255 for i in (1, 3, 5)) + (1.0,) for r in used]])
    names = font["name"]
    full = f"Tilawa Tajweed {name}"
    for i, value in {1: full, 3: f"{full} 1.0", 4: full, 6: f"TilawaTajweed-{name}", 16: None, 17: None, 25: None}.items():
        names.removeNames(nameID=i)
        if value:
            names.setName(value, i, 3, 1, 0x409)


def save(font, path):
    font.save(path)
    return Path(path).read_bytes()


def main():
    ayahs = json.loads((ROOT / "assets/quran/quran.json").read_text())["ayahs"]
    spans = json.loads((ROOT / "assets/quran/tajweed.json").read_text())
    palettes = json.loads((ROOT / "src/reader/tajweed-palette.json").read_text())
    words = sorted({(w, s) for a, row in zip(ayahs, spans) for w, s in zip(a["words"], row.split(" ")) if s})
    texts = [(w, *coloured(w, s)) for w, s in words]
    work = ROOT / ".cache"
    work.mkdir(exist_ok=True)

    # The app's weight only, and only the glyphs of the Mushaf's words.
    font = instancer.instantiateVariableFont(TTFont(SOURCE), {"wght": None})
    options = subset.Options(layout_features=["ccmp", "init", "medi", "fina", "rclt", "rlig", "curs", "kern", "mark", "mkmk"], glyph_names=True, notdef_outline=True, name_IDs=["*"], hinting=False)
    cutter = subset.Subsetter(options)
    cutter.populate(text=" " + "".join(w for w, *_ in texts))
    cutter.subset(font)
    base = work / "tajweed-base.ttf"
    save(font, base)

    # Which glyph takes which colour, read off the plain words.
    plain = Shaper(SOURCE)
    shaped = {w: plain(w) for w, *_ in texts}
    pairs, marks, small = set(), set(), set()
    classes = font["GDEF"].table.GlyphClassDef.classDefs
    for w, _, rule in texts:
        for g, at, *_ in shaped[w][0]:
            if rule[at]:
                pairs.add((g, rule[at]))
            (small if w[at] in SMALL_LETTERS else marks if classes.get(g) == 3 else set()).add(g)
    if marks & small:
        sys.exit(f"build-tajweed-font: {marks & small} serve both a sign and a small letter")

    order = font.getReverseGlyphMap()
    built, copy_of, used = build(base, sorted(pairs, key=lambda p: (RULES.index(p[1]), order[p[0]])), marks)
    origin = {c: p for p, c in copy_of.items()}

    # Shape every word both ways.
    test = Shaper(save(built, work / "tajweed-named.ttf"))
    # The basmala over a surah is one text of four words.
    first = list(zip(ayahs[0]["words"], spans[0].split(" ")))
    line = [coloured(w, s) for w, s in first]
    basmala = (" ".join(w for w, _ in first), " ".join(t for t, _ in line), [c for i, (_, rule) in enumerate(line) for c in [""] * (i > 0) + rule])
    shaped[basmala[0]] = plain(basmala[0])
    wrong = 0
    for w, text, rule in [*texts, basmala]:
        want, width = shaped[w]
        got, got_width = test(text)
        # HarfBuzz draws the colour characters as spaces of no width.
        seen = sorted((*origin.get(g, (g, "")), x, y) for g, _, x, y, _ in got if g != "space" and g not in TRIGGERS.values())
        expected = sorted((g, rule[at], x, y) for g, at, x, y, _ in want if g != "space")
        if seen != expected or width != got_width:
            wrong += 1
            if wrong <= 12:
                print(f"{w} {sorted(set(seen) ^ set(expected), key=lambda g: g[2])}")
    print(f"{len(texts)} coloured words shaped, {wrong} different from the plain word")
    if wrong:
        sys.exit(1)

    # What the fonts were made from: src/reader/__tests__/tajweed.test.ts checks that the app still matches.
    digest = hashlib.sha256("\n".join(sorted(t for _, t, _ in texts)).encode()).hexdigest()
    (ROOT / "assets/fonts/TilawaTajweed.json").write_text(json.dumps({"words": len(texts), "sha256": digest, "colours": palettes}, indent=2) + "\n")

    built["post"].formatType = 3
    for name in ("Light", "Dark"):
        dress(built, used, palettes[name.lower()], name)
        out = ROOT / f"assets/fonts/TilawaTajweed-{name}.ttf"
        size = len(save(built, out))
        print(f"{out.relative_to(ROOT)}: {len(built.getGlyphOrder())} glyphs, {len(pairs)} of them coloured, {size / 1024:.0f} KB")


main()

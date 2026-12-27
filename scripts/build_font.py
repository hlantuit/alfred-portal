"""Makes docs/assets/fonts/radio-canada.woff2 from the original variable font.

    py scripts/build_font.py <folder with the original RadioCanada TTF>

Radio Canada is published under the SIL Open Font License 1.1 (docs/assets/fonts/OFL.txt, which has to stay
next to the font). The page only needs weights 400 to 700 and the letters of the western European, Danish,
Norwegian and Inuit orthographies, so everything else is left out: about 60 kB instead of 450 kB.
Needs fontTools. The brotli step runs in node, because the Python module for it is rarely installed.
"""
import subprocess
import sys
import types
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "docs" / "assets" / "fonts"


def brotli_from_node():
    js = ("const z=require('zlib'),c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>{const b=Buffer.concat(c);process.stdout.write("
          "z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_MODE]:z.constants.BROTLI_MODE_FONT,[z.constants.BROTLI_PARAM_QUALITY]:11,"
          "[z.constants.BROTLI_PARAM_SIZE_HINT]:b.length}}))})")
    m = types.ModuleType("brotli")
    m.MODE_FONT = 2
    m.version = "1.1.0"
    m.compress = lambda data, mode=2, quality=11, **k: subprocess.run(["node", "-e", js], input=bytes(data), capture_output=True, check=True).stdout
    m.decompress = lambda data: subprocess.run(["node", "-e", "const c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>process.stdout.write(require('zlib').brotliDecompressSync(Buffer.concat(c))))"], input=bytes(data), capture_output=True, check=True).stdout
    return m


try:
    import brotli  # noqa: F401
except ImportError:
    sys.modules["brotli"] = brotli_from_node()

from fontTools import subset                     # noqa: E402
from fontTools.ttLib import TTFont               # noqa: E402
from fontTools.varLib import instancer           # noqa: E402

KEEP = [*range(0x20, 0x7F), *range(0xA0, 0xAD), *range(0xAE, 0x180), 0x18F, 0x259, 0x2BC, 0x2002, 0x2009, 0x200A, 0x2010, 0x2011, 0x2013, 0x2014, 0x2018, 0x2019, 0x201A,
        0x201C, 0x201D, 0x201E, 0x2022, 0x2026, 0x202F, 0x2032, 0x2033, 0x2039, 0x203A, 0x20AC, 0x2212, 0x2248, 0x2264, 0x2265]


def main(src):
    font = TTFont(next(f for f in Path(src).glob("RadioCanada*wdth*wght*.ttf") if "Italic" not in f.name))
    print("axes", [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font["fvar"].axes])
    font = instancer.instantiateVariableFont(font, {"wght": (400, 700), "wdth": (75, 100)})
    o = subset.Options()
    o.layout_features = ["kern", "mark", "mkmk", "ccmp", "locl", "liga", "tnum", "lnum", "case"]
    o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 25]   # copyright and licence records stay in the file
    o.name_languages = ["*"]
    o.notdef_outline = True
    o.hinting = False
    s = subset.Subsetter(o)
    s.populate(unicodes=KEEP)
    s.subset(font)
    have = set(font.getBestCmap())
    print("missing", [hex(c) for c in KEEP if c not in have])
    print("features", sorted({f.FeatureTag for t in ("GSUB", "GPOS") if t in font for f in font[t].table.FeatureList.FeatureRecord}))
    font.flavor = "woff2"
    OUT.mkdir(parents=True, exist_ok=True)
    f = OUT / "radio-canada.woff2"
    font.save(f)
    (OUT / "OFL.txt").write_bytes((Path(src) / "OFL.txt").read_bytes())
    again = TTFont(f)
    print(f.name, f.stat().st_size // 1024, "kB,", len(again.getGlyphOrder()), "glyphs, licence:", again["name"].getDebugName(13)[:60])


if __name__ == "__main__":
    main(sys.argv[1])

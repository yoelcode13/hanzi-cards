"""Builds hanzi-cards-pwa/fonts/nunito-pinyin-*.woff2.

Nunito has no ǐ ǒ ǖ ǘ ǚ ǜ (or Ǐ Ǒ), so phones drew them in another font.
This makes them from Nunito's own letters and tone marks.
Needs: npm i @fontsource/nunito ; pip install fonttools brotli
Usage: python3 make-pinyin-font.py <@fontsource/nunito/files> <output folder>
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen

src, out = sys.argv[1:3]
for w in (500, 600, 700, 800):
    lat, ext = (TTFont(f'{src}/nunito-{s}-{w}-normal.woff2') for s in ('latin', 'latin-ext'))

    def outline(font, name, dx=0, dy=0):
        rec = DecomposingRecordingPen(font.getGlyphSet()); font.getGlyphSet()[name].draw(rec)
        return lambda pen: rec.replay(TransformPen(pen, (1, 0, 0, 1, dx, dy)))

    def parts(font, ch):
        return font['glyf'][font.getBestCmap()[ord(ch)]].components

    def box(font, name):
        g = font['glyf'][name]; g.recalcBounds(font['glyf']); return g
    L = lat.getBestCmap()
    caron = parts(ext, 'ě')[1].glyphName                # sits right above a small letter
    capcaron = parts(ext, 'Ě')[1]
    mid = lambda font, name: (box(font, name).xMin + box(font, name).xMax) / 2
    marks = {'ǖ': (ext, parts(ext, 'ū')[1].glyphName), 'ǚ': (ext, caron),
             'ǘ': (lat, parts(lat, 'ú')[1].glyphName), 'ǜ': (lat, parts(lat, 'ù')[1].glyphName)}
    made = {}
    def add(ch, base, font, mark, dx, dy):
        pen = TTGlyphPen(None)
        outline(lat, base)(pen); outline(font, mark, round(dx), round(dy))(pen)
        made[ch] = (pen.glyph(), lat['hmtx'][base][0])
    add('ǐ', L[ord('ı')], ext, caron, mid(lat, L[ord('ı')]) - mid(ext, caron), 0)
    add('ǒ', L[ord('o')], ext, caron, parts(ext, 'ō')[1].x, 0)
    for ch, base in (('Ǐ', 'I'), ('Ǒ', 'O')):
        b = L[ord(base)]; add(ch, b, ext, capcaron.glyphName, mid(lat, b) - mid(ext, capcaron.glyphName), capcaron.y)
    ue = L[ord('ü')]; top = box(lat, ue).yMax; dots = parts(lat, 'ü')[1].x
    for ch, (font, mark) in marks.items():
        # keep each mark's own sideways position, and stack it just above the dots
        src_ch = {'ǖ': 'ū', 'ǚ': 'ǔ', 'ǘ': 'ú', 'ǜ': 'ù'}[ch]
        add(ch, ue, font, mark, parts(font, src_ch)[1].x, top + 45 - box(font, mark).yMin)
    names = ['.notdef'] + ['uni%04X' % ord(c) for c in made]
    fb = FontBuilder(lat['head'].unitsPerEm, isTTF=True); fb.setupGlyphOrder(names)
    fb.setupCharacterMap({ord(c): 'uni%04X' % ord(c) for c in made})
    fb.setupGlyf({'.notdef': TTGlyphPen(None).glyph(), **{'uni%04X' % ord(c): g for c, (g, _) in made.items()}})
    fb.setupHorizontalMetrics({'.notdef': (500, 0), **{n: (made[chr(int(n[3:], 16))][1], fb.font['glyf'][n].xMin) for n in names[1:]}})
    h, o = lat['hhea'], lat['OS/2']
    fb.setupHorizontalHeader(ascent=h.ascent, descent=h.descent, lineGap=h.lineGap)
    fb.setupNameTable({'copyright': 'Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito). Extra pinyin letters made for Hanzi Cards.',
        'familyName': 'Nunito Pinyin', 'styleName': str(w), 'licenseDescription': 'SIL Open Font License 1.1', 'licenseInfoURL': 'https://openfontlicense.org'})
    fb.setupOS2(usWeightClass=w, sTypoAscender=o.sTypoAscender, sTypoDescender=o.sTypoDescender, sTypoLineGap=o.sTypoLineGap, usWinAscent=o.usWinAscent, usWinDescent=o.usWinDescent)
    fb.setupPost(); fb.font.flavor = 'woff2'; fb.save(f'{out}/nunito-pinyin-{w}.woff2')

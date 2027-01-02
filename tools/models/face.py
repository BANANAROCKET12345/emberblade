"""Paints the face texture: python face.py <style> <out.png>. The image covers the front of the head (see face_uv in chars.py)."""
import sys, math
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 2048; Z0, H = 1.548, 0.252          # keep in step with chars.py
WIDE = 0.21
def px(x, t): return ((x + WIDE / 2) / WIDE * S, (1 - (0.06 + 0.94 * (H * t + 0.01) / (H + 0.02))) * S)
def m2p(m): return m / WIDE * S
def rgb(h, a=255): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)
def vgrad(stops):
    """Vertical gradient image from [(0..1, colour)]."""
    g = Image.new('RGBA', (1, 256))
    for y in range(256):
        u = y / 255
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= u <= b:
                k = (u - a) / (b - a or 1); g.putpixel((0, y), tuple(round(p + (q - p) * k) for p, q in zip(rgb(ca), rgb(cb)))); break
    return g

STYLES = {
    'hero': dict(skin='#ffe7da', iris=['#4a0916', '#c21a32', '#ff7a6e'], lash='#2b1d2a', brow='#a3a2c0', mouth='#b4525c', blush=50, tilt=0.30, open=0.86, brow_tilt=-0.10, shadow='#f1c6b8'),
}

def eye(img, st, side):
    cx, cy = px(side * 0.043, 0.425); hw, hh = m2p(0.0255), m2p(0.029) * st['open']
    def edge(a):  # a: 0..tau, outline of the opening
        x = math.cos(a); y = math.sin(a); ry = hh * (1.0 if y < 0 else 0.78)
        return (cx + side * x * hw, cy + y * ry * (1 - 0.10 * x * x) - st['tilt'] * x * hw * 0.5)
    shape = [edge(math.tau * i / 96) for i in range(96)]
    mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).polygon(shape, fill=255)
    white = Image.new('RGBA', (S, S), rgb('#fdf6f4')); img.paste(white, (0, 0), mask)
    # iris
    ix, iy = cx - side * hw * 0.06, cy + hh * 0.02; rx, ry = hw * 0.63, hh * 1.0
    box = [ix - rx, iy - ry, ix + rx, iy + ry]
    im = Image.new('L', (S, S), 0); ImageDraw.Draw(im).ellipse(box, fill=255); im = ImageChops.multiply(im, mask)
    g = vgrad([(0, st['iris'][0]), (0.5, st['iris'][1]), (1, st['iris'][2])]).resize((int(2 * rx) + 2, int(2 * ry) + 2))
    lay = Image.new('RGBA', (S, S), (0, 0, 0, 0)); lay.paste(g, (int(box[0]), int(box[1]))); img.paste(lay, (0, 0), im)
    d = ImageDraw.Draw(img)
    ring = Image.new('L', (S, S), 0); ImageDraw.Draw(ring).ellipse(box, outline=255, width=int(hw * 0.09)); img.paste(Image.new('RGBA', (S, S), rgb(st['iris'][0])), (0, 0), ImageChops.multiply(ring, mask))
    pm = Image.new('L', (S, S), 0); ImageDraw.Draw(pm).ellipse([ix - rx * 0.4, iy - ry * 0.52, ix + rx * 0.4, iy + ry * 0.30], fill=255)
    img.paste(Image.new('RGBA', (S, S), rgb('#1a0409')), (0, 0), ImageChops.multiply(pm, mask))
    glow = Image.new('L', (S, S), 0); ImageDraw.Draw(glow).ellipse([ix - rx * 0.62, iy + ry * 0.38, ix + rx * 0.62, iy + ry * 0.92], fill=150)
    img.paste(Image.new('RGBA', (S, S), rgb('#ffc4a8')), (0, 0), ImageChops.multiply(glow.filter(ImageFilter.GaussianBlur(S / 300)), im))
    # shade under the lid
    sh = Image.new('L', (S, S), 0); ImageDraw.Draw(sh).rectangle([cx - hw * 1.2, cy - hh * 1.2, cx + hw * 1.2, cy - hh * 0.42], fill=90)
    img.paste(Image.new('RGBA', (S, S), rgb('#6b4a68')), (0, 0), ImageChops.multiply(sh.filter(ImageFilter.GaussianBlur(S / 400)), mask))
    d = ImageDraw.Draw(img)
    d.ellipse([ix - rx * 0.62, iy - ry * 0.66, ix - rx * 0.10, iy - ry * 0.22], fill=rgb('#ffffff'))
    d.ellipse([ix + rx * 0.22, iy + ry * 0.26, ix + rx * 0.48, iy + ry * 0.46], fill=rgb('#fff2ee'))
    # upper lash: a band over the top edge, thicker towards the outer corner, with a flick
    top = [edge(math.pi + math.pi * i / 48) for i in range(49)]            # inner... over the top ... outer (side-dependent)
    if side < 0: top = top[::-1]                                           # always inner corner first
    outer = top[-1]; top = top + [(outer[0] + side * hw * 0.14, outer[1] - hh * 0.10), (outer[0] + side * hw * 0.32, outer[1] - hh * 0.36)]
    band = []
    for i, (x, y) in enumerate(top):
        u = i / (len(top) - 1); band.append((x, y - hh * (0.13 + 0.24 * u ** 1.5) * (1 - max(0.0, (u - 0.93) / 0.07))))
    d.polygon(top + band[::-1], fill=rgb(st['lash']))
    d.line([(x, y - hh * 0.50) for x, y in top[10:44]], fill=rgb('#d9a596'), width=int(S / 500))
    low = [edge(math.pi * i / 48) for i in range(49)]
    if side < 0: low = low[::-1]
    d.line(low[2:20], fill=rgb('#7a5560'), width=int(S / 420))
    # brow
    bx = [(side * (0.016 + 0.054 * u), 0.598 + st['brow_tilt'] * 0.12 * (0.5 - u) * 2 * -1 + 0.012 * math.sin(u * math.pi)) for u in [i / 20 for i in range(21)]]
    pts = [px(x, t) for x, t in bx]
    for i in range(20): d.line([pts[i], pts[i + 1]], fill=rgb(st['brow']), width=max(2, int(S / 170 * (1 - abs(i / 20 - 0.35) * 0.9))))

def glow(img, shape, col, blur):
    m = Image.new('L', (S, S), 0); ImageDraw.Draw(m).polygon(shape, fill=255)
    img.paste(Image.new('RGBA', (S, S), rgb(col)), (0, 0), m.filter(ImageFilter.GaussianBlur(blur)))
def almond(cx, cy, hw, hh, side, tilt):
    return [(cx + side * math.cos(a) * hw, cy + math.sin(a) * hh * (1 - 0.25 * math.cos(a) ** 2) - tilt * math.cos(a) * hw * 0.5) for a in [math.tau * i / 64 for i in range(64)]]
def teeth(d, x0, x1, t, h, n, col, up=True):
    for i in range(n):
        a = x0 + (x1 - x0) * i / n; b = x0 + (x1 - x0) * (i + 1) / n; m = (a + b) / 2
        d.polygon([px(a, t), px(b, t), px(m, t + (h if up else -h))], fill=rgb(col))

def paint_ghoul(st, img):
    d = ImageDraw.Draw(img)
    for s in (-1, 1):
        cx, cy = px(s * 0.045, 0.45); hw, hh = m2p(0.03), m2p(0.017)
        glow(img, almond(cx, cy, hw * 1.5, hh * 2.2, s, 0.5), '#3f3358', S / 70)
        glow(img, almond(cx, cy, hw * 1.15, hh * 1.4, s, 0.5), '#ffb22e', S / 160)
        ImageDraw.Draw(img).polygon(almond(cx, cy, hw, hh, s, 0.5), fill=rgb('#ffe066'))
        ImageDraw.Draw(img).ellipse([cx - hw * 0.12, cy - hh * 0.9, cx + hw * 0.12, cy + hh * 0.7], fill=rgb('#2a1204'))
        ImageDraw.Draw(img).line([px(s * 0.012, 0.50), px(s * 0.082, 0.585)], fill=rgb('#5f5280'), width=int(S / 110))
    d = ImageDraw.Draw(img)
    d.polygon([px(-0.046, 0.215), px(0, 0.165), px(0.046, 0.215), px(0.034, 0.15), px(0, 0.10), px(-0.034, 0.15)], fill=rgb('#2a1426'))
    teeth(d, -0.04, 0.04, 0.205, -0.028, 6, '#f4ecd9'); teeth(d, -0.03, 0.03, 0.125, 0.026, 5, '#f4ecd9')
def paint_shade(st, img):
    sh = Image.new('L', (S, S), 0); ImageDraw.Draw(sh).ellipse([S * 0.1, px(0, 0.75)[1], S * 0.9, px(0, 0.02)[1]], fill=255)
    img.paste(Image.new('RGBA', (S, S), rgb('#05090c')), (0, 0), sh.filter(ImageFilter.GaussianBlur(S / 40)))
    for s in (-1, 1):
        cx, cy = px(s * 0.043, 0.46); hw, hh = m2p(0.026), m2p(0.0065)
        glow(img, almond(cx, cy, hw * 1.3, hh * 2.6, s, 0.75), '#1fae9c', S / 150)
        ImageDraw.Draw(img).polygon(almond(cx, cy, hw, hh, s, 0.75), fill=rgb('#c8fff4'))
def paint_mask(st, img):
    d = ImageDraw.Draw(img)
    sh = Image.new('L', (S, S), 0); ImageDraw.Draw(sh).ellipse([S * 0.16, px(0, 0.92)[1], S * 0.84, px(0, -0.1)[1]], fill=255)
    edge = ImageChops.invert(sh).filter(ImageFilter.GaussianBlur(S / 50)); img.paste(Image.new('RGBA', (S, S), rgb('#b9a99a')), (0, 0), edge)
    d = ImageDraw.Draw(img)
    for s in (-1, 1):
        pts = [px(s * (0.022 + 0.05 * u), 0.445 - 0.03 * math.sin(u * math.pi)) for u in [i / 16 for i in range(17)]]
        d.line(pts, fill=rgb('#1c0a10'), width=int(S / 90), joint='curve')
        d.polygon([px(s * 0.036, 0.37), px(s * 0.058, 0.37), px(s * 0.047, 0.24)], fill=rgb('#b3122c'))
    d.line([px(0, 0.93), px(0, 0.60)], fill=rgb('#b3122c'), width=int(S / 70))
    x, y = px(0, 0.68); r = m2p(0.02)
    d.polygon(almond(x, y, r * 1.3, r * 0.75, 1, 0), fill=rgb('#e8b64c')); d.ellipse([x - r * 0.4, y - r * 0.4, x + r * 0.4, y + r * 0.4], fill=rgb('#1c0a10'))
    d.arc([px(-0.02, 0.2)[0], px(0, 0.21)[1], px(0.02, 0.2)[0], px(0, 0.15)[1]], 20, 160, fill=rgb('#7a2030'), width=int(S / 200))

def paint_goblin(st, img):
    d = ImageDraw.Draw(img)
    for s in (-1, 1):                                            # goggles
        x, y = px(s * 0.045, 0.47); r = m2p(0.036)
        d.ellipse([x - r, y - r, x + r, y + r], fill=rgb('#a9782a')); d.ellipse([x - r * .86, y - r * .86, x + r * .86, y + r * .86], fill=rgb('#e8b64c'))
        d.ellipse([x - r * .68, y - r * .68, x + r * .68, y + r * .68], fill=rgb('#12343a')); d.ellipse([x - r * .58, y - r * .58, x + r * .58, y + r * .58], fill=rgb('#2fb9b0'))
        d.ellipse([x - r * .46, y - r * .5, x - r * .06, y - r * .1], fill=rgb('#d8fffa'))
    d.rectangle([px(-0.012, 0.5)[0], px(0, 0.5)[1], px(0.012, 0.5)[0], px(0, 0.45)[1]], fill=rgb('#6b4630'))
    d.polygon([px(-0.05, 0.25), px(0.05, 0.25), px(0.038, 0.13), px(-0.038, 0.13)], fill=rgb('#3a1c1c'))
    teeth(d, -0.046, 0.046, 0.245, -0.03, 5, '#fff6dd'); teeth(d, -0.034, 0.034, 0.135, 0.03, 4, '#fff6dd')
def paint_brute(st, img):
    d = ImageDraw.Draw(img)
    for s in (-1, 1):
        x, y = px(s * 0.043, 0.44); hw, hh = m2p(0.02), m2p(0.011)
        d.polygon(almond(x, y, hw, hh, s, 0.5), fill=rgb('#fff6ea')); d.ellipse([x - hh * .55, y - hh * .6, x + hh * .55, y + hh * .6], fill=rgb('#2a1408'))
        d.line([px(s * 0.012, 0.455), px(s * 0.08, 0.53)], fill=rgb('#3b2a22'), width=int(S / 60))
    d.line([px(0.03, 0.62), px(0.06, 0.34)], fill=rgb('#a86a55'), width=int(S / 160))
    m = [px(0.05 * u, 0.185 - 0.03 * u * u) for u in [i / 12 - 1 for i in range(25)]]; d.line(m, fill=rgb('#5a2a22'), width=int(S / 110), joint='curve')
    for s in (-1, 1): d.polygon([px(s * 0.026, 0.17), px(s * 0.044, 0.165), px(s * 0.036, 0.255)], fill=rgb('#fff6ea'))
    x, y = px(0, 0.30); d.line([(x - m2p(0.014), y), (x + m2p(0.014), y)], fill=rgb('#b0755a'), width=int(S / 150))

def paint_reaper(st, img):
    d = ImageDraw.Draw(img)
    for s in (-1, 1):
        a, b, c, e = px(s * 0.016, 0.44), px(s * 0.078, 0.56), px(s * 0.082, 0.47), px(s * 0.03, 0.40)
        glow(img, [a, b, c, e], '#ff3a1a', S / 90); ImageDraw.Draw(img).polygon([a, b, c, e], fill=rgb('#ffd27a'))
    d = ImageDraw.Draw(img)
    d.line([px(0, 0.95), px(0, 0.40)], fill=rgb('#8a8aa6'), width=int(S / 70))
    d.polygon([px(-0.05, 0.30), px(0.05, 0.30), px(0.036, 0.06), px(-0.036, 0.06)], fill=rgb('#1c1c26'))
    for i in range(7):
        x = -0.042 + 0.014 * i; d.line([px(x, 0.29), px(x * 0.8, 0.07)], fill=rgb('#8a8aa6'), width=int(S / 130))
    for s in (-1, 1): d.line([px(s * 0.06, 0.36), px(s * 0.095, 0.30), px(s * 0.07, 0.12)], fill=rgb('#2a2a38'), width=int(S / 120))

SPECIAL = {'reaper': paint_reaper, 'ghoul': paint_ghoul, 'shade': paint_shade, 'mask': paint_mask, 'goblin': paint_goblin, 'brute': paint_brute, 'plain': lambda st, img: None}
STYLES.update(
    reaper=dict(skin='#3f3f52', kind='reaper'),
    twin=dict(skin='#ffe9de', iris=['#10296e', '#2f7fe0', '#a8e8ff'], lash='#1d2740', brow='#9db7dd', mouth='#b4525c', blush=60, tilt=0.26, open=0.92, brow_tilt=-0.06, shadow='#f1cbc0'),
    queen=dict(skin='#fdeae6', iris=['#5a2a00', '#e0961a', '#ffe27a'], lash='#2a0a14', brow='#c9b2bd', mouth='#a01028', blush=25, tilt=0.38, open=0.74, brow_tilt=-0.16, shadow='#efc9c6', lips=True, lid='#c2314f'),
    goblin=dict(skin='#a9cf7e', kind='goblin'), brute=dict(skin='#d79a78', kind='brute'), plain=dict(skin='#ffffff', kind='plain'),
    ghoul=dict(skin='#a99bc4', kind='ghoul'), shade=dict(skin='#10181d', kind='shade'), mask=dict(skin='#f3ede4', kind='mask'),
)

def paint(style, out):
    st = STYLES[style]; img = Image.new('RGBA', (S, S), rgb(st['skin']))
    if st.get('kind') in SPECIAL:
        SPECIAL[st['kind']](st, img)
    else:
        paint_anime(st, img)
    img = img.convert('RGB').resize((1024, 1024), Image.LANCZOS)
    ImageDraw.Draw(img).rectangle([0, 1024 - 40, 1024, 1024], fill=(255, 255, 255))   # vertex-coloured parts sample this white strip
    img.save(out)

def paint_anime(st, img):
    # shadow cast by the fringe, and blush
    sh = Image.new('L', (S, S), 0); ImageDraw.Draw(sh).rectangle([0, 0, S, px(0, 0.66)[1]], fill=200)
    img.paste(Image.new('RGBA', (S, S), rgb(st['shadow'])), (0, 0), sh.filter(ImageFilter.GaussianBlur(S / 90)))
    bl = Image.new('L', (S, S), 0); bd = ImageDraw.Draw(bl)
    for s in (-1, 1):
        x, y = px(s * 0.052, 0.285); bd.ellipse([x - m2p(0.028), y - m2p(0.013), x + m2p(0.028), y + m2p(0.013)], fill=st['blush'])
    img.paste(Image.new('RGBA', (S, S), rgb('#ff8f96')), (0, 0), bl.filter(ImageFilter.GaussianBlur(S / 110)))
    if st.get('lid'):
        for s in (-1, 1):
            x, y = px(s * 0.046, 0.50); glow(img, almond(x, y, m2p(0.034), m2p(0.02), s, st['tilt']), st['lid'], S / 130)
    for s in (-1, 1): eye(img, st, s)
    d = ImageDraw.Draw(img)
    # mouth: a small smile, and a nose shadow
    m = [px(0.017 * u, 0.178 + 0.010 * u * u) for u in [i / 12 - 1 for i in range(25)]]
    if st.get('lips'):
        d.polygon([px(0.016 * u, 0.178 + 0.006 * u * u + (0.012 - 0.008 * abs(u)) * (1 if i < 25 else -1)) for i, u in enumerate([j / 12 - 1 for j in range(25)] + [1 - j / 12 for j in range(25)])], fill=rgb(st['mouth']))
    else:
        d.line(m, fill=rgb(st['mouth']), width=int(S / 300), joint='curve')
    x, y = px(0.0, 0.150); d.line([(x - m2p(0.006), y), (x + m2p(0.006), y)], fill=rgb('#eeb9aa'), width=int(S / 400))
    x, y = px(0.006, 0.292); d.line([(x, y), (x + m2p(0.004), y + m2p(0.004))], fill=rgb('#e7ac9d'), width=int(S / 330))


if __name__ == '__main__': paint(sys.argv[1], sys.argv[2])

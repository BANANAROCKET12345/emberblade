"""Character definitions. Each returns [(Builder, subdivision levels)]. Metres, Z up, facing -Y, left is +X."""
from lib import *

Z0, H = 1.548, 0.252                      # chin height and head height
HC = (0, 0.005, Z0 + H * 0.55)
HEAD = [  # height 0..1, half width, front y, back y
    (0.00, 0.011, -0.082, -0.060), (0.05, 0.032, -0.089, -0.028), (0.12, 0.050, -0.094, 0.010), (0.22, 0.067, -0.098, 0.048),
    (0.34, 0.082, -0.100, 0.080), (0.46, 0.091, -0.100, 0.096), (0.58, 0.095, -0.098, 0.104), (0.70, 0.094, -0.093, 0.106),
    (0.81, 0.087, -0.082, 0.100), (0.90, 0.070, -0.063, 0.084), (0.96, 0.044, -0.036, 0.054), (0.995, 0.015, -0.008, 0.020)]
def face_uv(p): return ((p.x + 0.105) / 0.21, 0.06 + 0.94 * (p.z - (Z0 - 0.01)) / (H + 0.02))
def hz(t): return Z0 + H * t
def fy(x, t, off=0.0):
    """Front surface of the head at side offset x and height t, pushed out by off."""
    w, yf, yb = table(HEAD, t); yc, ry = (yf + yb) / 2, (yb - yf) / 2; q = min(0.97, abs(x) / w)
    return yc - ry * (1 - q ** 2.5) ** 0.4 - off
def by(x, t, off=0.0):
    w, yf, yb = table(HEAD, t); yc, ry = (yf + yb) / 2, (yb - yf) / 2; q = min(0.97, abs(x) / w)
    return yc + ry * (1 - q ** 2.5) ** 0.4 + off
def sx(y, t, off=0.0):
    w, yf, yb = table(HEAD, t); yc, ry = (yf + yb) / 2, (yb - yf) / 2; q = min(0.97, abs(y - yc) / ry)
    return w * (1 - q ** 2.5) ** 0.4 + off

def head(b, pal, jaw=1.0, ears=True):
    f0 = len(b.f)
    b.loft([ring_z((0, (yf + yb) / 2, hz(t)), w * lerp(jaw, 1, sstep(0.2, 0.55, t)), (yb - yf) / 2, (yb - yf) / 2, 24, 2.5) for t, w, yf, yb in HEAD], {'Head': 1}, pal['skin'])
    for k in range(f0, len(b.f)):
        idx, _ = b.f[k]
        if all(b.v[i].y < -0.035 for i in idx): b.f[k] = (idx, face_uv)
    zn = hz(0.31)
    b.loft([ring_y((0, -0.094, zn - 0.004), 0.008, 0.012, 8), ring_y((0, -0.1015, zn), 0.004, 0.006, 8), ring_y((0, -0.1045, zn + 0.002), 0.0012, 0.002, 8)], {'Head': 1}, pal['skin'])
    for s in (-1, 1):
        if ears: b.blob((s * 0.090, 0.014, hz(0.40)), (0.011, 0.02, 0.03), {'Head': 1}, pal['skin'])
    b.loft([ring_z((0, 0.028, z), r, r, r, 12) for z, r in ((1.44, 0.05), (1.50, 0.043), (1.56, 0.042), (1.60, 0.044))],
           [{'spine_03': 1}, {'neck_01': 1}, {'neck_01': .5, 'Head': .5}, {'Head': 1}], pal['skin_sh'])

def hair_col(pal, tip=0.0):
    return lambda u: mixc(mixc(pal['hair'], pal['hair_sh'], sstep(0.15, 0.8, u)), pal['hair_tip'], sstep(0.6, 1, u) * tip)
def lock(b, pal, pts, width, thick=0.013, n=9, tip=0.0, w={'Head': 1}): b.strand(pts, width, thick, w, hair_col(pal, tip), HC, n)
def hair_cap(b, pal, low=0.30):
    rings = []
    for t, w, yf, yb in HEAD:
        if t < low: continue
        front = lerp(-0.012, yf - 0.011, sstep(0.72, 0.90, t)); back = yb + 0.013; k = sstep(low, low + 0.15, t)
        rings.append(ring_z((0, (front + back) / 2, hz(t) + 0.005), (w + 0.012) * lerp(0.88, 1, k), (back - front) / 2, (back - front) / 2, 24, 2.3))
    b.loft(rings, {'Head': 1}, lambda p: mixc(pal['hair_sh'], pal['hair'], sstep(hz(0.35), hz(0.9), p.z)))
def bang(b, pal, x0, x1, t1, width=0.03):
    xm = lerp(x0, x1, 0.5)
    lock(b, pal, [(x0 * 0.22, -0.018, hz(1.012)), (x0 * 0.7, fy(x0 * 0.7, 0.91, 0.016), hz(0.91)), (xm, fy(xm, 0.77, 0.021), hz(0.77)),
                  (x1, fy(x1, t1 + 0.1, 0.018), hz(t1 + 0.1)), (x1 + (x1 - x0) * 0.3, fy(x1, t1, 0.008), hz(t1))], width)
def side_lock(b, pal, s, y, t0, t1, width=0.028, tip=0.0):
    lock(b, pal, [(s * sx(y + 0.02, 0.93, 0.004), y + 0.02, hz(0.93)), (s * sx(y, lerp(t0, t1, 0.25), 0.015), y, hz(lerp(t0, t1, 0.25))),
                  (s * sx(y - 0.004, lerp(t0, t1, 0.6), 0.016), y - 0.004, hz(lerp(t0, t1, 0.6))),
                  (s * (sx(y, max(0.05, lerp(t0, t1, 0.85)), 0.02)), y - 0.006, hz(lerp(t0, t1, 0.85))), (s * 0.064, y - 0.004, hz(t1))], width, tip=tip)

def torso(b, rows, col):
    b.loft([ring_z((0, yc, z), rx, rf, rb, 16) for z, rx, rf, rb, yc in rows],
           lambda p: chain(p.z, ['pelvis', 'spine_01', 'spine_02', 'spine_03'], [1.055, 1.164, 1.291], 0.045), col)
def torso_front(rows, x, z):
    rx, rf, rb, yc = table(rows, z); return yc - rf * (1 - min(0.95, abs(x) / rx) ** 2) ** 0.5
def arm(b, rows, col, yc=0.054, z=1.418, n=12):
    b.loft([ring_x((x, yc, z), r, r, n) for x, r in rows], lambda p: chain(p.x, ['spine_03', 'upperarm_l', 'lowerarm_l', 'hand_l'], [0.150, 0.392, 0.641], 0.035), col)
def hand(b, col, scale=1.0, yc=0.050, z=1.414):
    b.loft([ring_x((x, yc, z), ry * scale, rz * scale, 10, 3.0) for x, ry, rz in ((.632, .028, .024), (.66, .040, .029), (.70, .046, .033), (.74, .044, .033), (.768, .030, .026))], {'hand_l': 1}, col)
    b.blob((0.69, 0.006, z - 0.008), (0.03 * scale, 0.014 * scale, 0.014 * scale), {'hand_l': 1}, col, 8, 5)
def leg(b, rows, col, x=0.111, n=12):
    b.loft([ring_z((x - 0.006 * sstep(0.7, 0.93, z), y, z), r, r, r, n) for z, r, y in rows],
           lambda p: chain(-p.z, ['pelvis', 'thigh_l', 'calf_l', 'foot_l'], [-0.95, -0.535, -0.075], 0.04), col)
def foot(b, col, sole, x=0.111, scale=1.0):
    b.loft([ring_y((x, y, zt / 2), rx * scale, zt / 2, 10, 3.0) for y, rx, zt in ((.13, .030, .08), (.105, .042, .105), (.04, .046, .11), (-.03, .050, .088), (-.10, .050, .068), (-.15, .044, .056), (-.18, .030, .04))],
           lambda p: chain(-p.y, ['foot_l', 'ball_l'], [0.065], 0.02), lambda p: sole if p.z < 0.012 else col)
def skirt(b, rows, outer, inner, hem, gap=0.6, n=20, thick=0.012, drop=0.0):
    rings, cols = [], []
    for k, (z, rx, rf, rb, yc) in enumerate(rows):
        o, i = [], []; tk = k / (len(rows) - 1)
        for j in range(n):
            a = -pi / 2 + gap + (tau - 2 * gap) * j / (n - 1); c, s = cos(a), sin(a); zz = z - drop * tk * max(0, s) ** 1.3
            ry = rb if s > 0 else rf
            o.append(V((rx * c, yc + ry * s, zz))); i.append(V(((rx - thick) * c, yc + (ry - thick) * s, zz + 0.003)))
        rings.append(o + i[::-1]); cols.append([hem if k == len(rows) - 1 else outer] * n + [inner] * n)
    def w(p):
        t = max(0, min(1, (rows[0][0] - p.z) / (rows[0][0] - rows[-1][0]))); wt = 0.6 * t * sstep(0.02, 0.10, abs(p.x))
        cs = 1 - sstep(0.2, 0.52, p.z); sd = '_l' if p.x > 0 else '_r'
        return {'pelvis': 1 - wt, 'thigh' + sd: wt * (1 - cs), 'calf' + sd: wt * cs}
    b.loft(rings, w, cols)

def hero():
    pal = {k: hexc(v) for k, v in dict(skin='#ffe7da', skin_sh='#f6cdbd', coat='#413d5a', coat2='#2a2739', crimson='#c0142f', crimson_d='#7a0c20',
                                      gold='#e8b64c', gold_d='#a9782a', hair='#f4f5fb', hair_sh='#b4b9d6', hair_tip='#ee8fa6', boot='#2f2b40').items()}
    hd, bd = Builder(), Builder()
    # ---- head and hair
    head(hd, pal); hair_cap(hd, pal)
    for x0, x1, t1 in ((-.080, -.079, .45), (-.053, -.046, .55), (-.026, -.017, .61), (.006, .015, .52), (.033, .044, .60), (.058, .066, .54), (.082, .082, .44)): bang(hd, pal, x0, x1, t1)
    for s in (-1, 1):
        side_lock(hd, pal, s, -0.062, 0.9, -0.16, 0.026, tip=0.8); side_lock(hd, pal, s, -0.02, 0.9, 0.10, 0.034)
    for x in (-.06, -.031, 0, .031, .06):
        lock(hd, pal, [(x, by(x, .6, .010), hz(.6)), (x * 1.04, by(x, .34, .016), hz(.34)), (x, by(x, .16, .03), hz(.12)), (x * 0.9, 0.055, hz(-0.14))], 0.032)
    T = V((0, by(0, 0.88, 0.0), hz(0.90)))
    for i, ln in ((-2, .0), (-1, .10), (0, .16), (1, .08), (2, .02), (-0.5, .20), (0.6, .13)):
        dx = i * 0.024
        lock(hd, pal, [T, T + V((dx * .6, .065, .012)), T + V((dx * 1.2, .125, -.06)), T + V((dx * 1.6 + .01, .150, -.23)), T + V((dx * 1.4 + .02, .135, -.41)),
                       T + V((dx * .7 + .03, .10, -.56 - ln))], 0.036, 0.017, 13, tip=1.0)
    hd.blob(T + V((0, .026, .0)), (.034, .026, .032), {'Head': 1}, pal['crimson'])
    lock(hd, pal, [(0, -.02, hz(1.0)), (.014, -.045, hz(1.12)), (.045, -.04, hz(1.19)), (.075, -.012, hz(1.15))], 0.011, 0.006, 7)
    # ---- body
    TOR = [(.90, .140, .100, .105, .030), (.96, .158, .106, .112, .030), (1.02, .146, .098, .098, .025), (1.08, .118, .086, .082, .020), (1.14, .116, .088, .080, .015),
           (1.22, .132, .104, .086, .010), (1.30, .148, .124, .092, .010), (1.36, .158, .108, .094, .012), (1.41, .160, .088, .090, .015), (1.45, .100, .070, .075, .020), (1.475, .055, .050, .055, .025)]
    torso(bd, TOR, lambda p: mixc(pal['coat2'], pal['coat'], sstep(0.95, 1.3, p.z)))
    bd.loft([ring_z((0, .026, z - (0.02 if 1.5 < z else 0) * 0), r, r, r, 14) for z, r in ((1.455, .060), (1.49, .057), (1.518, .064), (1.521, .058), (1.49, .05), (1.46, .048))],
            lambda p: chain(p.z, ['spine_03', 'neck_01'], [1.485], 0.03), [pal['coat'], pal['coat'], pal['coat'], pal['gold'], pal['coat2'], pal['coat2']])
    # mantle over the shoulders
    def cape_ring(rx, ry, zf, zb, zs, inset=0.0):
        out = []
        for j in range(24):
            a = tau * j / 24; c, s = cos(a), sin(a); z = lerp(zb if s > 0 else zf, zs, abs(c) ** 1.3)
            out.append(V(((rx - inset) * c, .02 + (ry - inset) * s, z + inset * 0.4)))
        return out
    def cape_w(p):
        a = sstep(.10, .21, abs(p.x)); return {'spine_03': 1 - .75 * a, ('upperarm_l' if p.x > 0 else 'upperarm_r'): .75 * a}
    bd.loft([cape_ring(.066, .066, 1.50, 1.50, 1.50), cape_ring(.13, .10, 1.465, 1.47, 1.475), cape_ring(.205, .132, 1.39, 1.36, 1.482), cape_ring(.228, .15, 1.345, 1.27, 1.478),
             cape_ring(.236, .156, 1.33, 1.245, 1.474), cape_ring(.236, .156, 1.33, 1.245, 1.474, .012), cape_ring(.12, .09, 1.45, 1.45, 1.455, .0)], cape_w,
            [pal['crimson'], pal['crimson'], pal['crimson'], pal['crimson'], pal['gold'], pal['crimson_d'], pal['crimson_d']])
    for s, z in ((-1, 1.20), (-1, 1.26), (1, 1.20), (1, 1.26)): bd.blob((s * .036, torso_front(TOR, .036, z) - .002, z), (.013, .007, .013), chain(z, ['spine_01', 'spine_02', 'spine_03'], [1.164, 1.291]), pal['gold'], 8, 5)
    # sash, knot, tails and buckle
    bd.loft([ring_z((0, .02, z), rx, rf, rf * .97, 16) for z, rx, rf in ((1.058, .121, .090), (1.072, .131, .099), (1.116, .129, .098), (1.13, .118, .088))], lambda p: chain(p.z, ['pelvis', 'spine_01'], [1.055], .04), pal['crimson'])
    bd.blob((.088, -.078, 1.094), (.03, .022, .026), {'pelvis': 1}, pal['crimson_d'])
    for dx, ln in ((0, 0), (.03, .08)):
        bd.strand([(.088, -.082, 1.09), (.12 + dx, -.105, 1.0), (.14 + dx, -.11, .88), (.135 + dx, -.10, .76 + ln)], .03, .006, {'pelvis': .6, 'thigh_l': .4}, lambda u: mixc(pal['crimson'], pal['gold'] if u > .93 else pal['crimson_d'], u), (0, .03, 1.0), 8)
    bd.blob((0, -.084, 1.094), (.026, .01, .026), {'pelvis': 1}, pal['gold'])
    # coat tails, open at the front
    skirt(bd, [(1.105, .124, .092, .088, .018), (1.02, .172, .128, .136, .025), (.88, .214, .156, .186, .030), (.74, .246, .176, .226, .035), (.62, .268, .190, .252, .040), (.60, .272, .192, .256, .040)],
          pal['coat'], pal['crimson'], pal['gold'], drop=0.16)
    # left side, mirrored
    v0 = bd.mark()
    arm(bd, [(.11, .062), (.15, .062), (.19, .056), (.26, .051), (.34, .046), (.392, .044), (.45, .046), (.50, .043), (.60, .037), (.645, .032)], pal['coat'])
    bd.loft([ring_x((x, .054, 1.418), r, r, 12) for x, r in ((.47, .045), (.482, .053), (.490, .052), (.56, .049), (.612, .046), (.620, .047), (.630, .038))],
            lambda p: chain(p.x, ['lowerarm_l', 'hand_l'], [0.641], 0.03), [pal['gold'], pal['gold'], pal['coat2'], pal['coat2'], pal['coat2'], pal['gold'], pal['gold']])
    hand(bd, pal['coat2'], 1.12)
    legc = lambda p: pal['coat2'] if p.z > .80 else pal['skin'] if p.z > .70 else pal['boot']
    leg(bd, [(.93, .088, .050), (.88, .096, .050), (.802, .090, .046), (.798, .089, .046), (.702, .080, .040), (.698, .082, .040), (.60, .068, .035), (.535, .061, .033), (.47, .064, .044), (.39, .069, .056), (.28, .055, .062), (.16, .043, .070), (.085, .041, .076)], legc)
    bd.loft([ring_z((.107, .041, z), r, r, r, 12) for z, r in ((.64, .076), (.66, .087), (.70, .090), (.704, .093), (.722, .093), (.726, .08))], {'thigh_l': 1}, [pal['boot'], pal['boot'], pal['boot'], pal['gold'], pal['gold'], pal['gold']])
    bd.strand([(.111, -.046, .625), (.111, -.068, .57), (.111, -.066, .52), (.111, -.05, .465)], .04, .016, {'thigh_l': .5, 'calf_l': .5}, pal['gold'], (.111, .04, .54), 7, flat=0.5)
    foot(bd, pal['boot'], pal['crimson'], scale=1.12)
    bd.mirror(*v0)
    for pts, wd, col in (([(.10, .04, 1.500), (.17, .04, 1.522), (.25, .045, 1.512), (.325, .05, 1.478)], .082, 'gold'), ([(.16, .04, 1.486), (.23, .045, 1.494), (.30, .05, 1.470), (.355, .052, 1.436)], .070, 'gold_d')):
        bd.strand(pts, wd, .022, {'upperarm_l': .7, 'spine_03': .3}, pal[col], (.2, .045, 1.40), 8, flat=0.5, tip=0.02)
    # gold piping down the front of the coat
    bd.loft([ring_z((0, torso_front(TOR, 0, z) - .002, z), .011, .006, .006, 8) for z in (1.135, 1.20, 1.28, 1.36, 1.42, 1.455)], lambda p: chain(p.z, ['spine_01', 'spine_02', 'spine_03'], [1.164, 1.291]), pal['gold'])
    return [(hd, 1), (bd, 1)]


# ---------------------------------------------------------------- shared pieces for the other figures
def P(**k): return {n: hexc(v) for n, v in k.items()}
def grow(rows, k, cols=(1,)): return [tuple(v * k if i in cols else v for i, v in enumerate(r)) for r in rows]
TOR_F = [(.90, .140, .100, .105, .030), (.96, .158, .106, .112, .030), (1.02, .146, .098, .098, .025), (1.08, .118, .086, .082, .020), (1.14, .116, .088, .080, .015),
         (1.22, .132, .104, .086, .010), (1.30, .148, .124, .092, .010), (1.36, .158, .108, .094, .012), (1.41, .160, .088, .090, .015), (1.45, .100, .070, .075, .020), (1.475, .055, .050, .055, .025)]
TOR_M = [(.90, .145, .105, .110, .030), (.96, .160, .110, .115, .030), (1.02, .155, .105, .105, .025), (1.08, .146, .100, .096, .020), (1.14, .150, .102, .096, .015),
         (1.22, .168, .112, .102, .010), (1.30, .184, .120, .108, .010), (1.36, .190, .114, .108, .012), (1.41, .184, .094, .100, .015), (1.45, .110, .075, .080, .020), (1.475, .060, .055, .060, .025)]
ARM = [(.11, .062), (.15, .062), (.19, .056), (.26, .051), (.34, .046), (.392, .044), (.45, .046), (.50, .043), (.60, .037), (.645, .032)]
LEG = [(.93, .088, .050), (.88, .096, .050), (.80, .090, .046), (.70, .081, .040), (.60, .068, .035), (.535, .061, .033), (.47, .064, .044), (.39, .069, .056), (.28, .055, .062), (.16, .043, .070), (.085, .041, .076)]
GR, GL = V((-.70, .046, 1.412)), V((.70, .046, 1.412))       # middle of each fist
FWD, UP = V((0, -1, 0)), V((0, 0, 1))

def limbs(bd, armc, handc, legc, footc, sole, ak=1.0, lk=1.0, hk=1.12, fk=1.12):
    """Left arm, hand, leg and foot. Returns the mark to mirror from once the caller has added its own left-side parts."""
    m = bd.mark(); arm(bd, grow(ARM, ak), armc); hand(bd, handc, hk); leg(bd, grow(LEG, lk), legc); foot(bd, footc, sole, scale=fk); return m
def cuff(bd, x0, x1, r, col, rim, bone='lowerarm_l'):
    bd.loft([ring_x((x, .054, 1.418), rr, rr, 12) for x, rr in ((x0, r * .86), (x0 + .012, r), (x1 - .012, r * .94), (x1, r * .8))], {bone: 1}, [rim, col, col, rim])
def hood(b, col, off=0.03, low=-0.10, recess=0.0, peak=True):
    rings = []
    for t in (low, 0.0, .12, .25, .4, .55, .7, .82, .9, .96, .995):
        w, yf, yb = table(HEAD, max(t, 0.02)); w = max(w, 0.07) if t < 0.3 else w; yb = max(yb, 0.07)
        front = lerp(recess, yf - off * 0.8, sstep(0.80, 0.97, t)); back = yb + off
        rings.append(ring_z((0, (front + back) / 2, hz(t) + 0.006), w + off, (back - front) / 2, (back - front) / 2, 24, 2.3))
    b.loft(rings, {'Head': 1}, col)
    if peak: b.strand([(0, .05, hz(1.0)), (0, .13, hz(1.03)), (0, .19, hz(.88)), (0, .21, hz(.66))], .06, .035, {'Head': 1}, col, HC, 7, flat=0.8)
def hood_rim(b, col, off=0.034, wide=0.014):
    side = lambda s: [(s * sx(-0.012, t, off), -0.012 - 0.03 * sstep(0.6, 0.95, t), hz(t)) for t in (0.0, .25, .5, .72)]
    pts = side(-1) + [(-0.055, fy(.055, .9, off * 0.7), hz(.9)), (0, fy(0, .96, off * 0.7), hz(.965)), (0.055, fy(.055, .9, off * 0.7), hz(.9))] + side(1)[::-1]
    b.strand(pts, wide, wide * 0.7, {'Head': 1}, col, HC, 19, flat=0.8, tip=1.0, taper=99)
def helmet(b, col, low=0.0, off=0.017):
    rings = []
    for t in (low, .08, .2, .34, .46, .58, .7, .81, .9, .96, .995):
        w, yf, yb = table(HEAD, max(t, 0.05)); w = max(w, 0.06)
        rings.append(ring_z((0, (yf + yb) / 2, hz(t) + 0.004), w + off, (yb - yf) / 2 + off, (yb - yf) / 2 + off, 24, 2.4))
    b.loft(rings, {'Head': 1}, col)
def horn(b, s, pts, width, col, n=8): b.strand([(s * x, y, z) for x, y, z in pts], width, width, {'Head': 1}, col, (0, 0, hz(0.5)), n, flat=1.0, tip=0.02, taper=1.3)
def robe(bd, rows, outer, inner, hem, gap=0.0, drop=0.0, n=22): skirt(bd, rows, outer, inner, hem, gap=gap, n=n, drop=drop)

def thrall():
    pal = P(skin='#c4b4ea', skin_sh='#9c8bcd', hair='#5a3f7c', hair_sh='#3a2852', hair_tip='#c0507a', bone='#efe6d6', cloth='#b0304a', cloth2='#6e1a2c', wrap='#d8cfc0', claw='#2a2030')
    hd, bd = Builder(), Builder()
    head(hd, pal, jaw=0.92); hair_cap(hd, pal, low=0.42)
    for x, y, z, dx, dy, dz in ((-.06, -.03, 1.0, -.07, -.05, .09), (0, -.045, 1.0, .0, -.09, .11), (.06, -.03, 1.0, .07, -.05, .09), (-.085, .03, .9, -.10, .02, .07), (.085, .03, .9, .10, .02, .07),
                                (-.04, .07, .97, -.05, .09, .10), (.04, .07, .97, .05, .09, .10), (0, .10, .86, 0, .13, .04), (-.07, .08, .7, -.09, .11, -.02), (.07, .08, .7, .09, .11, -.02)):
        lock(hd, pal, [(x * .8, y * .8, hz(z - .06)), (x + dx * .5, y + dy * .5, hz(z) + dz * .6), (x + dx, y + dy, hz(z) + dz)], .036, .02, 6, tip=0.6)
    for s in (-1, 1): horn(hd, s, [(.062, -.05, hz(.86)), (.085, -.085, hz(.98)), (.075, -.10, hz(1.14))], .018, pal['bone'])
    for s in (-1, 1): hd.strand([(s * .088, .01, hz(.42)), (s * .12, .03, hz(.50)), (s * .155, .05, hz(.60))], .03, .008, {'Head': 1}, pal['skin'], HC, 6)     # pointed ears
    torso(bd, grow(TOR_M, .88, (1, 2, 3)), lambda p: mixc(pal['skin_sh'], pal['skin'], sstep(1.0, 1.35, p.z)))
    robe(bd, [(1.09, .135, .095, .092, .02), (1.0, .168, .118, .124, .025), (.86, .19, .13, .15, .03), (.76, .20, .135, .16, .03)], pal['cloth'], pal['cloth2'], pal['cloth2'], gap=0.0, drop=0.10)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.07, .138, .096), (1.085, .146, .104), (1.12, .144, .102), (1.13, .134, .094))], {'pelvis': .6, 'spine_01': .4}, pal['wrap'])
    m = limbs(bd, pal['skin'], pal['skin'], lambda p: pal['skin'] if p.z < .78 else pal['cloth2'], pal['skin_sh'], pal['skin_sh'], ak=.92, lk=.9, hk=1.3, fk=1.15)
    cuff(bd, .47, .60, .052, pal['wrap'], pal['wrap']); cuff(bd, .20, .27, .06, pal['wrap'], pal['wrap'], 'upperarm_l')
    for dy, dz in ((-.03, .012), (0, .0), (.03, -.006)): bd.strand([(.75, .046 + dy, 1.41 + dz), (.80, .04 + dy * 1.3, 1.40), (.86, .02 + dy * 1.6, 1.37)], .011, .011, {'hand_l': 1}, pal['claw'], (.7, .05, 1.41), 5, flat=1.0, taper=1.2)
    bd.loft([ring_z((.107, .05, z), r, r, r, 12) for z, r in ((.30, .05), (.31, .058), (.40, .072), (.41, .066))], {'calf_l': 1}, pal['wrap'])
    bd.mirror(*m)
    return [(hd, 1), (bd, 0)]

def acolyte():
    pal = P(skin='#f3ede4', skin_sh='#d8cdbf', robe='#9a1c2e', robe2='#5f0f1c', lining='#2a0d14', gold='#e8b64c', gold_d='#a9782a', wood='#4a3326', gem='#ff5a3c', glove='#2a0d14')
    hd, bd = Builder(), Builder()
    head(hd, pal, ears=False); hood(hd, pal['robe']); hood_rim(hd, pal['gold'], wide=0.008)
    torso(bd, TOR_F, lambda p: mixc(pal['robe2'], pal['robe'], sstep(1.0, 1.35, p.z)))
    robe(bd, [(1.10, .124, .094, .090, .018), (1.0, .18, .135, .145, .025), (.8, .24, .18, .21, .03), (.5, .30, .225, .27, .035), (.2, .345, .255, .31, .04), (.075, .36, .265, .325, .04), (.055, .362, .267, .327, .04)],
         pal['robe'], pal['lining'], pal['gold'])
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.06, .122, .092), (1.075, .132, .10), (1.115, .13, .099), (1.13, .12, .09))], {'pelvis': .5, 'spine_01': .5}, pal['gold'])
    bd.strand([(0, -.10, 1.09), (0, -.135, .95), (0, -.165, .75), (0, -.185, .5)], .045, .006, lambda u: {'pelvis': 1}, lambda u: pal['gold'] if u > .9 or u < .06 else pal['robe2'], (0, .03, .9), 8, tip=1.0, taper=99)
    bd.loft([ring_z((0, .024, z), rx, ry, ry, 20) for z, rx, ry in ((1.50, .07, .07), (1.47, .14, .105), (1.40, .215, .135), (1.36, .232, .148), (1.352, .236, .15), (1.37, .20, .12))],
            lambda p: {'spine_03': 1 - .6 * sstep(.12, .22, abs(p.x)), ('upperarm_l' if p.x > 0 else 'upperarm_r'): .6 * sstep(.12, .22, abs(p.x))},
            [pal['robe'], pal['robe'], pal['robe'], pal['robe'], pal['gold'], pal['robe2']])
    m = bd.mark()
    bd.loft([ring_x((x, .054, 1.418), r, r, 12) for x, r in ((.11, .064), (.16, .064), (.26, .060), (.392, .062), (.50, .078), (.60, .098), (.625, .104), (.61, .080), (.55, .05))],
            lambda p: chain(p.x, ['spine_03', 'upperarm_l', 'lowerarm_l'], [.150, .392], .035), [pal['robe']] * 6 + [pal['gold'], pal['lining'], pal['lining']])
    arm(bd, [(.50, .036), (.60, .034), (.645, .032)], pal['glove']); hand(bd, pal['glove'], 1.05)
    leg(bd, grow(LEG, .9), pal['lining']); foot(bd, pal['lining'], pal['robe2'])
    bd.mirror(*m)
    g = GR; w = {'hand_r': 1}
    rod(bd, g + V((0, 0, -.78)), g + V((0, 0, .50)), .014, w, pal['wood'])
    bd.strand([g + V((0, .0, .46)), g + V((.07, 0, .56)), g + V((.06, 0, .68)), g + V((-.02, 0, .73)), g + V((-.07, 0, .66))], .016, .016, w, pal['gold'], g + V((0, 0, .60)), 9, flat=1.0, tip=0.3, taper=3)
    bd.blob(g + V((0, 0, .615)), (.038, .038, .05), w, pal['gem'], 8, 6)
    return [(hd, 1), (bd, 0)]

def wraith():
    pal = P(skin='#10181d', skin_sh='#0c1216', suit='#27414a', suit2='#172a31', teal='#49d6c0', teal_d='#1f8a7c', steel='#c9d6dd', wrap='#3a5a63', hair='#27414a', hair_sh='#172a31', hair_tip='#49d6c0')
    hd, bd = Builder(), Builder()
    head(hd, pal, ears=False); hood(hd, pal['suit'], off=0.026)
    for i, (dx, ln) in enumerate(((-.03, .0), (.03, .12))):          # scarf tails
        hd.strand([(dx, .10, hz(.02)), (dx * 2, .19, hz(-.05)), (dx * 3, .30, hz(-.32)), (dx * 3.4, .36, hz(-.75 - ln)), (dx * 3, .40, hz(-1.1 - ln))], .05, .008,
                  lambda u: {'Head': max(0, 1 - u * 3), 'spine_03': min(1, u * 3)}, lambda u: mixc(pal['teal'], pal['teal_d'], u), (0, 0, 1.3), 12)
    hd.loft([ring_z((0, .02, z), rx, ry, ry, 20) for z, rx, ry in ((1.50, .075, .075), (1.515, .098, .095), (1.56, .10, .10), (1.575, .08, .082))], {'neck_01': .6, 'Head': .4}, pal['teal'])
    torso(bd, grow(TOR_F, .97, (1,)), lambda p: mixc(pal['suit2'], pal['suit'], sstep(1.0, 1.35, p.z)))
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.05, .124, .092), (1.065, .132, .10), (1.11, .128, .098), (1.125, .118, .09))], {'pelvis': .5, 'spine_01': .5}, pal['wrap'])
    robe(bd, [(1.09, .124, .09, .088, .018), (1.0, .165, .12, .13, .025), (.86, .195, .135, .165, .03), (.72, .21, .14, .185, .03)], pal['suit2'], pal['teal_d'], pal['teal'], gap=0.75, drop=0.14)
    m = limbs(bd, lambda p: pal['suit'] if p.x < .45 else pal['wrap'], pal['suit2'], lambda p: pal['suit'] if p.z > .5 else pal['wrap'], pal['suit2'], pal['teal_d'], ak=.95, lk=.93)
    bd.strand([(.10, .04, 1.495), (.17, .04, 1.512), (.24, .045, 1.50), (.30, .05, 1.47)], .07, .018, {'upperarm_l': .7, 'spine_03': .3}, pal['suit2'], (.2, .045, 1.40), 8, flat=0.5, tip=0.02)
    bd.mirror(*m)
    for g, hb, s in ((GR, 'hand_r', 1), (GL, 'hand_l', -1)):
        blade(bd, {hb: 1}, g, FWD, UP, .36, .034, pal['steel'], pal['teal'], pal['suit2'], pal['teal_d'], handle=.13, guard=.035, curve=-.25)
    return [(hd, 1), (bd, 0)]

def bomber():
    pal = P(skin='#a9cf7e', skin_sh='#86ab60', hood='#d9772b', hood2='#9c4a16', leather='#6b4630', leather2='#472c1e', gold='#e8b64c', iron='#2b2b33', spark='#ffd34a', wrap='#e9dcc0', hair='#d9772b', hair_sh='#9c4a16', hair_tip='#d9772b')
    hd, bd = Builder(), Builder()
    head(hd, pal, jaw=1.05, ears=False); hood(hd, pal['hood'], off=0.03)
    for s in (-1, 1): hd.strand([(s * .088, .0, hz(.44)), (s * .14, .02, hz(.50)), (s * .20, .04, hz(.56))], .04, .009, {'Head': 1}, pal['skin'], HC, 6)
    torso(bd, TOR_M, lambda p: mixc(pal['leather2'], pal['leather'], sstep(1.0, 1.35, p.z)))
    robe(bd, [(1.10, .152, .104, .10, .02), (1.0, .185, .13, .135, .025), (.85, .205, .145, .16, .03), (.74, .212, .15, .168, .03)], pal['leather'], pal['leather2'], pal['hood2'], gap=0.0)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.06, .15, .104), (1.075, .16, .112), (1.12, .158, .11), (1.135, .148, .102))], {'pelvis': .5, 'spine_01': .5}, pal['hood2'])
    for x in (-.11, 0, .11): bd.blob((x, -.118 + abs(x) * .18, 1.02), (.04, .03, .045), {'pelvis': 1}, pal['iron'], 8, 6)          # bombs on the belt
    bd.blob((0, .155, 1.27), (.13, .075, .15), {'spine_02': .5, 'spine_03': .5}, pal['leather2'], 10, 6, 3.0)                       # pack
    for x in (-.06, .06): bd.blob((x, .17, 1.45), (.05, .05, .05), {'spine_03': 1}, pal['iron'], 8, 6)
    m = limbs(bd, lambda p: pal['hood'] if p.x < .42 else pal['wrap'], pal['leather2'], lambda p: pal['leather2'] if p.z > .45 else pal['leather'], pal['leather'], pal['leather2'], hk=1.3, fk=1.2)
    cuff(bd, .44, .62, .056, pal['leather'], pal['gold'])
    bd.mirror(*m)
    bd.blob(GR + V((0, -.02, .10)), (.085, .085, .085), {'hand_r': 1}, pal['iron'], 12, 8)
    bd.loft([ring_z(tuple(GR + V((0, -.02, z))), r, r, r, 8) for z, r in ((.165, .03), (.18, .032), (.20, .03))], {'hand_r': 1}, pal['gold'])
    bd.strand([GR + V((0, -.02, .19)), GR + V((.02, -.03, .25)), GR + V((.05, -.02, .29))], .008, .008, {'hand_r': 1}, lambda u: pal['spark'] if u > .7 else pal['wrap'], GR, 6, flat=1.0, tip=0.6, taper=9)
    return [(hd, 1), (bd, 0)]

def warden():
    pal = P(skin='#5d7fa8', skin_sh='#3a5479', steel='#6c8fb8', steel2='#3a5479', dark='#232f47', trim='#d5deea', glow='#8fe9ff', cloth='#1f6fb0', gold='#e8b64c', wood='#3b2a22')
    hd, bd = Builder(), Builder()
    helmet(hd, lambda p: pal['dark'] if p.y < -.045 and hz(.38) < p.z < hz(.52) else (pal['trim'] if p.z < hz(.1) else pal['steel']))
    for s in (-1, 1): hd.blob((s * .04, -.108, hz(.45)), (.022, .006, .011), {'Head': 1}, pal['glow'], 8, 5)
    hd.strand([(0, -.09, hz(.92)), (0, -.03, hz(1.12)), (0, .07, hz(1.16)), (0, .15, hz(1.02)), (0, .18, hz(.78))], .03, .05, {'Head': 1}, pal['cloth'], (0, 0, hz(.5)), 9, flat=0.9, tip=0.15)
    hd.loft([ring_z((0, .028, z), r, r, r, 12) for z, r in ((1.44, .055), (1.50, .05), (1.56, .05))], [{'spine_03': 1}, {'neck_01': 1}, {'Head': 1}], pal['dark'])
    torso(bd, grow(TOR_M, 1.06, (1, 2, 3)), lambda p: pal['trim'] if 1.13 < p.z < 1.16 or p.z > 1.445 else mixc(pal['steel2'], pal['steel'], sstep(1.0, 1.35, p.z)))
    bd.blob((0, -.125, 1.31), (.05, .018, .06), {'spine_03': 1}, pal['gold'], 8, 6, 3.0)
    robe(bd, [(1.10, .16, .11, .105, .02), (1.02, .20, .14, .145, .025), (.90, .225, .155, .17, .03), (.80, .235, .16, .18, .03), (.785, .236, .161, .181, .03)], pal['steel2'], pal['dark'], pal['trim'], gap=0.5)
    m = limbs(bd, lambda p: pal['dark'] if p.x < .2 else pal['steel'], pal['steel2'], lambda p: pal['dark'] if p.z > .62 else pal['steel'], pal['steel2'], pal['dark'], ak=1.1, lk=1.08, hk=1.25, fk=1.25)
    for pts, wd, c in (([(.09, .04, 1.505), (.17, .04, 1.535), (.26, .045, 1.52), (.34, .05, 1.475)], .095, 'steel'), ([(.17, .04, 1.49), (.25, .045, 1.50), (.32, .05, 1.47), (.375, .052, 1.43)], .08, 'trim')):
        bd.strand(pts, wd, .026, {'upperarm_l': .7, 'spine_03': .3}, pal[c], (.2, .045, 1.40), 8, flat=0.5, tip=0.02)
    cuff(bd, .43, .63, .062, pal['steel'], pal['trim'])
    bd.strand([(.111, -.05, .64), (.111, -.078, .575), (.111, -.074, .51), (.111, -.055, .45)], .05, .02, {'thigh_l': .5, 'calf_l': .5}, pal['trim'], (.111, .04, .54), 7, flat=0.5)
    bd.mirror(*m)
    sw = {'lowerarm_l': 1}                                                                                          # tower shield on the left arm
    bd.blob((.54, -.045, 1.38), (.19, .028, .30), sw, lambda p: pal['trim'] if abs(p.x - .54) > .155 or abs(p.z - 1.38) > .25 else pal['steel2'], 14, 8, 4.0)
    bd.blob((.54, -.078, 1.40), (.06, .014, .10), sw, pal['gold'], 8, 6, 3.0)
    w = {'hand_r': 1}; rod(bd, GR + FWD * -.10, GR + FWD * .50, .016, w, pal['wood'])
    bd.blob(GR + FWD * .56, (.07, .075, .07), w, pal['steel2'], 10, 6)
    for d in ((1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (.7, 0, .7), (-.7, 0, .7), (.7, 0, -.7), (-.7, 0, -.7), (0, -1, 0)):
        c = GR + FWD * .56; bd.strand([c + V(d) * .05, c + V(d) * .09, c + V(d) * .125], .016, .016, w, pal['trim'], c, 4, flat=1.0, taper=1.2)
    return [(hd, 1), (bd, 0)]

def crusher():
    pal = P(skin='#d79a78', skin_sh='#b0755a', iron='#55556a', iron2='#33333f', bone='#efe6d6', fur='#6a4a38', fur2='#46301f', strap='#3b2a22', gold='#e8b64c', core='#ff8a2a', wood='#4a3326', hair='#3b2a22', hair_sh='#241812', hair_tip='#3b2a22')
    hd, bd = Builder(), Builder()
    head(hd, pal, jaw=1.22)
    rings = []
    for t in (.50, .58, .7, .81, .9, .96, .995):
        w, yf, yb = table(HEAD, t); rings.append(ring_z((0, (yf + yb) / 2, hz(t) + 0.004), w + .02, (yb - yf) / 2 + .02, (yb - yf) / 2 + .02, 24, 2.4))
    hd.loft(rings, {'Head': 1}, lambda p: pal['gold'] if p.z < hz(.56) else pal['iron'])
    hd.strand([(0, -.125, hz(.62)), (0, -.128, hz(.48)), (0, -.122, hz(.36))], .016, .012, {'Head': 1}, pal['iron'], HC, 5, flat=0.6, tip=0.5, taper=9)       # nose guard
    for s in (-1, 1): horn(hd, s, [(.10, .0, hz(.74)), (.19, -.01, hz(.82)), (.25, -.04, hz(1.02)), (.22, -.07, hz(1.26))], .034, pal['bone'], 10)
    for x in (-.05, 0, .05): lock(hd, pal, [(x, by(x, .4, .01), hz(.42)), (x * 1.2, .10, hz(.12)), (x * 1.1, .11, hz(-.2))], .04, .016, 6)
    B = grow(TOR_M, 1.26, (1, 2, 3))
    torso(bd, B, lambda p: mixc(pal['skin_sh'], pal['skin'], sstep(1.05, 1.35, p.z)))
    for z0, z1, x0, x1 in ((1.16, 1.44, -.16, .14), (1.16, 1.44, .16, -.14)):                                       # crossed straps
        bd.strand([(lerp(x0, x1, u), torso_front(B, lerp(x0, x1, u), lerp(z0, z1, u)) - .006, lerp(z0, z1, u)) for u in (0, .33, .66, 1)], .022, .006, lambda u: chain(lerp(z0, z1, u), ['spine_01', 'spine_02', 'spine_03'], [1.164, 1.291]),
                  pal['strap'], (0, .03, 1.3), 7, tip=1.0, taper=99)
    bd.blob((0, torso_front(B, 0, 1.30) - .004, 1.30), (.045, .014, .045), {'spine_03': 1}, pal['gold'], 10, 6)
    robe(bd, [(1.12, .19, .135, .128, .02), (1.02, .235, .165, .17, .025), (.86, .26, .18, .20, .03), (.70, .27, .185, .21, .03), (.68, .272, .187, .212, .03)], pal['fur'], pal['fur2'], pal['bone'], gap=0.0, drop=0.06)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.07, .185, .13), (1.085, .20, .142), (1.14, .198, .14), (1.155, .186, .13))], {'pelvis': .5, 'spine_01': .5}, lambda p: pal['gold'] if abs(p.x) < .05 and p.y < 0 else pal['strap'])
    m = limbs(bd, pal['skin'], pal['strap'], lambda p: pal['fur2'] if p.z > .5 else pal['iron'], pal['iron2'], pal['strap'], ak=1.42, lk=1.28, hk=1.55, fk=1.45)
    cuff(bd, .44, .63, .076, pal['iron'], pal['gold']); cuff(bd, .20, .28, .086, pal['strap'], pal['gold'], 'upperarm_l')
    bd.strand([(.09, .04, 1.52), (.18, .04, 1.56), (.28, .045, 1.54), (.36, .05, 1.49)], .10, .03, {'upperarm_l': .7, 'spine_03': .3}, pal['iron'], (.2, .045, 1.40), 8, flat=0.5, tip=0.02)
    bd.mirror(*m)
    w = {'hand_r': 1}; rod(bd, GR + FWD * -.25, GR + FWD * .62, .024, w, pal['wood'])
    c = GR + FWD * .72
    bd.loft([ring_d(c + V((x, 0, 0)), (1, 0, 0), r, 8, 4.0, u=(0, 1, 0), rv=r * 1.15) for x, r in ((-.21, .10), (-.19, .125), (-.05, .125), (-.035, .105), (.035, .105), (.05, .125), (.19, .125), (.21, .10))], w,
            [pal['iron2'], pal['iron'], pal['iron'], pal['core'], pal['core'], pal['iron'], pal['iron'], pal['iron2']])
    return [(hd, 1), (bd, 0)]

def fringe(hd, pal, spec, width=0.03):
    for x0, x1, t1 in spec: bang(hd, pal, x0, x1, t1, width)
def pauldron(bd, col, col2, k=1.0, z=0.0):
    for pts, wd, c in (([(.10, .04, 1.500 + z), (.17, .04, 1.522 + z), (.25, .045, 1.512 + z), (.325 * k, .05, 1.478 + z)], .082 * k, col), ([(.16, .04, 1.486 + z), (.23, .045, 1.494 + z), (.30 * k, .05, 1.470 + z), (.355 * k, .052, 1.436 + z)], .070 * k, col2)):
        bd.strand(pts, wd, .022 * k, {'upperarm_l': .7, 'spine_03': .3}, c, (.2, .045, 1.40), 8, flat=0.5, tip=0.02)

def iron_reaper():
    pal = P(skin='#4e4e68', skin_sh='#34344a', iron='#66709a', iron2='#3a4060', edge='#d9b25a', glow='#ff5a2a', core='#ffb347', cloth='#7a1626', cloth2='#3c0a13', bone='#e8dfcf', wood='#2a2028')
    hd, bd = Builder(), Builder()
    head(hd, pal, jaw=1.18, ears=False)
    hd.strand([(0, -.10, hz(.74)), (0, -.075, hz(1.0)), (0, .02, hz(1.12)), (0, .11, hz(1.0)), (0, .13, hz(.7))], .022, .03, {'Head': 1}, pal['edge'], (0, 0, hz(.5)), 9, flat=0.9, tip=0.3, taper=4)
    for s in (-1, 1):
        horn(hd, s, [(.085, -.01, hz(.78)), (.19, -.03, hz(.92)), (.27, -.10, hz(1.12)), (.25, -.20, hz(1.38)), (.17, -.26, hz(1.58))], .042, pal['bone'], 12)
        hd.strand([(s * .085, -.03, hz(.30)), (s * .12, -.07, hz(.16)), (s * .10, -.12, hz(.0))], .03, .014, {'Head': 1}, pal['edge'], HC, 6, flat=0.6)      # cheek blades
    hd.loft([ring_z((0, .028, z), r, r, r, 12) for z, r in ((1.44, .07), (1.50, .065), (1.57, .07))], [{'spine_03': 1}, {'neck_01': 1}, {'Head': 1}], pal['iron2'])
    B = grow(TOR_M, 1.32, (1, 2, 3))
    torso(bd, B, lambda p: pal['glow'] if 1.155 < p.z < 1.175 or 1.385 < p.z < 1.40 else mixc(pal['iron2'], pal['iron'], sstep(1.0, 1.35, p.z)))
    bd.blob((0, torso_front(B, 0, 1.29) - .004, 1.29), (.06, .02, .07), {'spine_03': 1}, pal['core'], 10, 6)
    bd.loft([ring_z((0, torso_front(B, 0, 1.29) + .01, 1.29 + dz), r, .03, .03, 10) for dz, r in ((0, .085), (0, .10))][:1] + [ring_z((0, torso_front(B, 0, 1.29) - .012, 1.29), .10, .012, .012, 10)], {'spine_03': 1}, pal['edge'], caps=(True, True))
    robe(bd, [(1.12, .20, .142, .135, .02), (1.02, .25, .175, .185, .025), (.84, .285, .195, .225, .03), (.62, .30, .205, .24, .03), (.42, .31, .21, .25, .03)], pal['cloth'], pal['cloth2'], pal['cloth2'], gap=0.55, drop=0.22)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.06, .195, .138), (1.075, .212, .152), (1.14, .21, .15), (1.155, .196, .138))], {'pelvis': .5, 'spine_01': .5}, lambda p: pal['edge'] if abs(p.x) < .06 and p.y < 0 else pal['iron2'])
    m = limbs(bd, lambda p: pal['iron'] if p.x < .42 else pal['iron2'], pal['iron2'], lambda p: pal['iron2'] if p.z > .56 or p.z < .2 else pal['iron'], pal['iron2'], pal['glow'], ak=1.5, lk=1.36, hk=1.6, fk=1.55)
    pauldron(bd, pal['iron'], pal['edge'], 1.22, .03)
    for x, z in ((.17, 1.57), (.24, 1.565), (.31, 1.535)): bd.strand([(x, .045, z), (x + .02, .04, z + .07), (x + .05, .03, z + .15)], .022, .022, {'upperarm_l': .7, 'spine_03': .3}, pal['bone'], (x, .045, z - .1), 5, flat=1.0, taper=1.2)
    cuff(bd, .42, .64, .082, pal['iron'], pal['glow']); cuff(bd, .19, .29, .092, pal['iron'], pal['edge'], 'upperarm_l')
    bd.strand([(.111, -.06, .66), (.111, -.095, .58), (.111, -.09, .50), (.111, -.065, .42)], .06, .025, {'thigh_l': .5, 'calf_l': .5}, pal['edge'], (.111, .04, .54), 7, flat=0.5)
    bd.mirror(*m)
    blade(bd, {'hand_r': 1}, GR, FWD, UP, 1.0, .15, pal['iron'], pal['core'], pal['wood'], pal['edge'], handle=.40, guard=.10, thick=.02, back=0.75, n=9)
    return [(hd, 1), (bd, 0)]

def storm_twins():
    pal = P(skin='#ffe9de', skin_sh='#f3cbbd', white='#e4ecfc', white2='#7ea3e6', blue='#3468d6', blue2='#223f96', gold='#e8c35a', ice='#bfeaff', ice2='#6fb8ff', hair='#e8f3ff', hair_sh='#9fbfe8', hair_tip='#5fa0ff', steel='#dfeeff')
    hd, bd = Builder(), Builder()
    head(hd, pal); hair_cap(hd, pal)
    fringe(hd, pal, ((-.080, -.079, .47), (-.053, -.046, .56), (-.026, -.017, .60), (.006, .015, .56), (.033, .044, .60), (.058, .066, .55), (.082, .082, .47)))
    for s in (-1, 1):
        side_lock(hd, pal, s, -0.062, 0.9, 0.0, 0.026, tip=0.6); side_lock(hd, pal, s, -0.02, 0.9, 0.16, 0.034)
        T = V((s * .094, .035, hz(.80)))
        for j, ln in ((-.03, .0), (-.01, .10), (.012, .16), (.034, .05)):
            lock(hd, pal, [T, T + V((s * .06, .025 + j, .03)), T + V((s * .125, .05 + j, -.09)), T + V((s * .15, .06 + j, -.30)), T + V((s * .135 + j, .065, -.55)), T + V((s * .11 + j, .05, -.78 - ln))], .034, .016, 12, tip=1.0)
        hd.blob(T + V((s * .012, .0, .0)), (.032, .034, .034), {'Head': 1}, pal['gold'])
    for x in (-.06, -.031, 0, .031, .06): lock(hd, pal, [(x, by(x, .6, .010), hz(.6)), (x * 1.04, by(x, .34, .016), hz(.34)), (x, by(x, .16, .03), hz(.12)), (x * 0.9, 0.05, hz(-0.06))], 0.032)
    hd.strand([(-.05, fy(.05, .93, .02), hz(.95)), (0, fy(0, .97, .022), hz(1.0)), (.05, fy(.05, .93, .02), hz(.95))], .012, .012, {'Head': 1}, pal['gold'], HC, 7, flat=0.8, tip=1.0, taper=99)      # circlet
    hd.blob((0, fy(0, .96, .026), hz(.985)), (.014, .01, .02), {'Head': 1}, pal['ice2'], 8, 5)
    TOR = grow(TOR_F, .96, (1,))
    torso(bd, TOR, lambda p: pal['blue'] if 1.44 < p.z else pal['gold'] if 1.425 < p.z else mixc(pal['white2'], pal['white'], sstep(1.0, 1.3, p.z)))
    bd.blob((0, torso_front(TOR, 0, 1.37) - .004, 1.37), (.03, .012, .036), {'spine_03': 1}, pal['ice2'], 8, 6)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.06, .118, .09), (1.075, .128, .098), (1.12, .126, .097), (1.135, .116, .088))], {'pelvis': .5, 'spine_01': .5}, pal['blue'])
    robe(bd, [(1.09, .122, .092, .088, .018), (1.02, .19, .15, .155, .025), (.93, .25, .20, .21, .03), (.85, .285, .23, .24, .03), (.835, .288, .232, .243, .03)], pal['blue'], pal['blue2'], pal['gold'])
    robe(bd, [(1.10, .124, .094, .090, .018), (1.04, .185, .145, .15, .025), (.96, .24, .19, .20, .03), (.905, .265, .212, .222, .03), (.89, .268, .214, .225, .03)], pal['white'], pal['white2'], pal['ice2'])
    m = bd.mark()
    arm(bd, ARM, lambda p: pal['blue'] if p.x < .19 else pal['skin'] if p.x < .33 else pal['white'])
    bd.loft([ring_x((x, .054, 1.418), r, r, 12) for x, r in ((.33, .050), (.345, .056), (.45, .062), (.58, .082), (.61, .088), (.60, .066), (.55, .045))], lambda p: chain(p.x, ['upperarm_l', 'lowerarm_l'], [.392], .035),
            [pal['gold'], pal['white'], pal['white'], pal['white'], pal['blue'], pal['blue2'], pal['blue2']])
    hand(bd, pal['white2'], 1.05)
    leg(bd, [(.93, .088, .050), (.88, .096, .050), (.802, .090, .046), (.798, .089, .046), (.742, .084, .042), (.738, .086, .042), (.60, .068, .035), (.535, .061, .033), (.47, .064, .044), (.39, .069, .056), (.28, .055, .062), (.16, .043, .070), (.085, .041, .076)],
        lambda p: pal['white2'] if p.z > .80 else pal['skin'] if p.z > .74 else pal['white'])
    bd.loft([ring_z((.107, .041, z), r, r, r, 12) for z, r in ((.68, .08), (.70, .092), (.742, .096), (.746, .098), (.762, .098), (.766, .084))], {'thigh_l': 1}, [pal['white'], pal['white'], pal['white'], pal['blue'], pal['blue'], pal['blue']])
    foot(bd, pal['white'], pal['blue'], scale=1.12)
    bd.strand([(.10, .04, 1.50), (.17, .04, 1.522), (.24, .045, 1.51), (.30, .05, 1.48)], .066, .018, {'upperarm_l': .7, 'spine_03': .3}, pal['gold'], (.2, .045, 1.40), 8, flat=0.5, tip=0.02)
    for a, ln, wd in ((.25, .42, .05), (.75, .52, .06), (1.25, .40, .045)):                                                        # wings of ice
        o = V((.09, .13, 1.36)); d = V((cos(a), .25, sin(a))).normalized()
        bd.strand([o, o + d * ln * .45, o + d * ln], wd, wd * .45, {'spine_03': 1}, lambda u: mixc(pal['ice2'], pal['ice'], u), o - V((0, .3, 0)), 6, flat=1.0, tip=0.02, taper=1.6)
    bd.mirror(*m)
    blade(bd, {'hand_r': 1}, GR, FWD, UP, .82, .018, pal['steel'], pal['ice2'], pal['blue2'], pal['gold'], handle=.15, guard=.06, thick=.006)
    blade(bd, {'hand_l': 1}, GL, FWD, UP, .5, .018, pal['steel'], pal['ice2'], pal['blue2'], pal['gold'], handle=.13, guard=.05, thick=.006)
    return [(hd, 1), (bd, 1)]

def crimson_sovereign():
    pal = P(skin='#fdeae6', skin_sh='#efc6c0', red='#b5132e', red2='#6d0a1c', black='#2a1820', gold='#f0c45a', gold_d='#b08228', hair='#fbf4f4', hair_sh='#d2b9c6', hair_tip='#e0566e', steel='#f0dfe2', glow='#ff4d68')
    hd, bd = Builder(), Builder()
    head(hd, pal); hair_cap(hd, pal)
    fringe(hd, pal, ((-.082, -.090, .40), (-.055, -.066, .52), (-.024, -.034, .66), (.024, .034, .66), (.055, .066, .52), (.082, .090, .40)), 0.032)
    long = lambda u: {'Head': max(0.0, 1 - u * 2.2), 'spine_03': min(1.0, u * 2.2) * (1 - sstep(.6, 1, u) * .6), 'spine_01': min(1.0, u * 2.2) * sstep(.6, 1, u) * .6}
    for s in (-1, 1):
        side_lock(hd, pal, s, -0.02, 0.9, 0.14, 0.034)
        lock(hd, pal, [(s * sx(-.045, .9, .004), -.045, hz(.92)), (s * sx(-.06, .6, .016), -.06, hz(.6)), (s * .10, -.075, hz(.2)), (s * .115, -.10, hz(-.35)), (s * .10, -.115, hz(-.95))], .03, .013, 12, tip=0.9, w=long)
    for i, x in enumerate((-.09, -.066, -.04, -.013, .013, .04, .066, .09)):
        ln = (.0, .10, .05, .16, .12, .04, .11, .02)[i]
        lock(hd, pal, [(x * .8, by(x * .8, .8, .012), hz(.8)), (x, by(x, .45, .018), hz(.45)), (x * 1.25, .085, hz(.0)), (x * 1.7, .125, hz(-.8)), (x * 2.0, .15, hz(-1.75)), (x * 2.1, .14, hz(-2.5 - ln * 3))], .04, .016, 14, tip=1.0, w=long)
    hd.loft([ring_z((0, .004, hz(t)), r, r, r, 20) for t, r in ((.86, .082), (.88, .090), (.95, .088), (.97, .078))], {'Head': 1}, pal['gold'])                       # crown
    for k in range(9):
        a = tau * k / 9 + pi / 2; x, y = .085 * cos(a), .004 + .085 * sin(a); h = .16 if k == 4 else .10 if k % 2 == 0 else .07
        hd.strand([(x, y, hz(.94)), (x * 1.08, y * 1.08, hz(.94) + h * .55), (x * 1.12, y * 1.12, hz(.94) + h)], .016, .012, {'Head': 1}, pal['gold'], (0, 0, hz(.9)), 5, flat=1.0, taper=1.2)
    hc = V((0, .17, hz(.55))); hw = {'Head': .6, 'spine_03': .4}                                                                                                # halo
    hd.loft([ring_d(hc + V((cos(a), 0, sin(a))) * .27, (-sin(a), 0, cos(a)), .012, 6) for a in [tau * i / 28 for i in range(28)]] + [ring_d(hc + V((.27, 0, 0)), (0, 0, 1), .012, 6)], hw, pal['gold'], caps=(False, False))
    for k in range(12):
        a = tau * k / 12; d = V((cos(a), 0, sin(a))); ln = .13 if k % 3 == 0 else .07
        hd.strand([hc + d * .27, hc + d * (.27 + ln * .5), hc + d * (.27 + ln)], .016, .008, hw, pal['gold'] if k % 3 else pal['glow'], hc, 5, flat=1.0, taper=1.2)
    torso(bd, TOR_F, lambda p: pal['gold'] if 1.425 < p.z < 1.445 else mixc(pal['red2'], pal['red'], sstep(1.0, 1.3, p.z)))
    bd.loft([ring_z((0, torso_front(TOR_F, 0, z) - .002, z), .02 - (z - 1.14) * .03, .006, .006, 8) for z in (1.135, 1.20, 1.28, 1.36, 1.42)], lambda p: chain(p.z, ['spine_01', 'spine_02', 'spine_03'], [1.164, 1.291]), pal['gold'])
    for x in (-.11, -.055, 0, .055, .11):                                                                                                                       # standing collar
        bd.strand([(x, .065, 1.46), (x * 1.5, .105, 1.60), (x * 2.0, .125, 1.77 - abs(x) * .4)], .05, .008, {'spine_03': .8, 'neck_01': .2}, lambda u: mixc(pal['red2'], pal['gold'], sstep(.75, 1, u)), (0, -.1, 1.55), 7, tip=0.12, taper=3)
    robe(bd, [(1.10, .124, .094, .090, .018), (1.0, .20, .15, .165, .025), (.8, .29, .21, .26, .03), (.5, .37, .27, .35, .035), (.2, .425, .31, .41, .04), (.07, .44, .32, .43, .04), (.045, .442, .322, .432, .04)],
         pal['red'], pal['black'], pal['gold'], n=26)
    robe(bd, [(1.11, .128, .098, .094, .018), (1.02, .205, .155, .17, .025), (.86, .28, .205, .25, .03), (.66, .335, .245, .315, .033), (.645, .337, .247, .317, .033)], pal['black'], pal['red2'], pal['gold'], gap=0.55, drop=0.32, n=24)
    bd.loft([ring_z((0, .02, z), rx, rf, rf, 16) for z, rx, rf in ((1.06, .12, .092), (1.075, .132, .10), (1.12, .13, .099), (1.135, .12, .09))], {'pelvis': .5, 'spine_01': .5}, pal['gold'])
    m = limbs(bd, lambda p: pal['red'] if p.x < .2 else pal['skin'] if p.x < .36 else pal['black'], pal['black'], pal['black'], pal['black'], pal['red'], ak=.96, lk=.9)
    pauldron(bd, pal['gold'], pal['gold_d'], 1.05)
    cuff(bd, .36, .40, .05, pal['gold'], pal['gold'])
    bd.mirror(*m)
    blade(bd, {'hand_r': 1}, GR, FWD, UP, 1.05, .03, pal['steel'], pal['glow'], pal['black'], pal['gold'], handle=.22, guard=.09, thick=.008, n=9)
    return [(hd, 1), (bd, 1)]

CHARS = {'hero': hero, 'thrall': thrall, 'acolyte': acolyte, 'wraith': wraith, 'bomber': bomber, 'warden': warden, 'crusher': crusher,
         'boss_iron_reaper': iron_reaper, 'boss_storm_twins': storm_twins, 'boss_crimson_sovereign': crimson_sovereign}

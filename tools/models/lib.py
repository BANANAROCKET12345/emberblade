"""Builds anime-style characters from lofted cross-sections. Runs inside Blender (see build.py)."""
import bpy, bmesh, math
from mathutils import Vector as V
from math import sin, cos, pi, tau

def hexc(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
def lerp(a, b, t): return a + (b - a) * t
def mixc(a, b, t): return tuple(lerp(a[i], b[i], t) for i in range(3))
def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def table(rows, x):
    """Linear lookup in rows sorted by their first column."""
    if x <= rows[0][0]: return rows[0][1:]
    for a, b in zip(rows, rows[1:]):
        if x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0]); return tuple(lerp(p, q, t) for p, q in zip(a[1:], b[1:]))
    return rows[-1][1:]
def chain(x, bones, joints, r=0.05):
    """Weights along a bone chain: each joint hands over from one bone to the next across 2r."""
    w = {bones[0]: 1.0}
    for b, j in zip(bones[1:], joints):
        t = sstep(j - r, j + r, x)
        for k in list(w): w[k] *= 1 - t
        w[b] = t
    return w
def spline(pts, n):
    """Catmull-Rom through pts, n samples."""
    P = [V(p) for p in pts]; P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]; out = []
    for i in range(n):
        u = i / (n - 1) * (len(P) - 3); k = min(int(u), len(P) - 4); t = u - k
        a, b, c, d = P[k:k + 4]
        out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out
def sup(c, e): return math.copysign(abs(c) ** (2 / e), c)
def ring_z(c, rx, rf, rb, n=16, ex=2.0):
    """Horizontal ring: rf is the reach to the front (-y), rb to the back."""
    return [V((c[0] + rx * sup(cos(tau * i / n), ex), c[1] + (rb if sin(tau * i / n) > 0 else rf) * sup(sin(tau * i / n), ex), c[2])) for i in range(n)]
def ring_x(c, ry, rz, n=12, ex=2.0):
    return [V((c[0], c[1] + ry * sup(cos(tau * i / n), ex), c[2] + rz * sup(sin(tau * i / n), ex))) for i in range(n)]
def ring_y(c, rx, rz, n=12, ex=2.0):
    return [V((c[0] + rx * sup(cos(tau * i / n), ex), c[1], c[2] + rz * sup(sin(tau * i / n), ex))) for i in range(n)]

class Builder:
    def __init__(s): s.v = []; s.w = []; s.c = []; s.f = []
    def add(s, p, w, c): s.v.append(V(p)); s.w.append(dict(w)); s.c.append(c); return len(s.v) - 1
    def loft(s, rings, w, col, caps=(True, True), closed=True, uv=None):
        """w and col: one value, one per ring, or a function of the point."""
        ids = []
        for k, r in enumerate(rings):
            wk = w[k] if isinstance(w, list) else w; ck = col[k] if isinstance(col, list) else col
            ids.append([s.add(p, wk(p) if callable(wk) else wk, ck[i] if isinstance(ck, list) else ck(p) if callable(ck) else ck) for i, p in enumerate(r)])
        n = len(rings[0])
        for a, b in zip(ids, ids[1:]):
            for i in range(n if closed else n - 1):
                j = (i + 1) % n; s.f.append(((a[i], a[j], b[j], b[i]), uv))
        for end, on in ((0, caps[0]), (-1, caps[1])):
            if on:
                r = ids[end]; c = sum((s.v[i] for i in r), V()) / n; ci = s.add(c, s.w[r[0]], s.c[r[0]])
                for i in range(n): s.f.append(((r[i], r[(i + 1) % n], ci), uv))
        return ids
    def blob(s, c, r, w, col, n=10, m=6, ex=2.0):
        """Ellipsoid centred at c with radii r."""
        rings = []
        for k in range(1, m):
            a = pi * k / m; rings.append(ring_z((c[0], c[1], c[2] - r[2] * cos(a)), r[0] * sin(a), r[1] * sin(a), r[1] * sin(a), n, ex))
        s.loft(rings, w, col)
    def strand(s, pts, width, thick, w, col, centre, n=9, flat=0.35, tip=0.04, taper=2.4):
        """A tapering lock of hair or cloth along pts; col maps 0..1 along it to a colour."""
        P = spline(pts, n); rings = []; cols = []; ws = []
        for k, p in enumerate(P):
            u = k / (n - 1); t = (P[min(k + 1, n - 1)] - P[max(k - 1, 0)]).normalized()
            out = p - V(centre); out = (out - t * out.dot(t)); out = out.normalized() if out.length > 1e-5 else V((0, -1, 0))
            side = t.cross(out).normalized()
            g = (sstep(0, 0.16, u) * 0.75 + 0.25) * (1 - u ** taper) + tip
            a, h = width * g, thick * (g * 0.7 + 0.3 * (1 - u))
            rings.append([p - side * a, p - side * a * 0.55 + out * h, p + side * a * 0.55 + out * h, p + side * a,
                          p + side * a * 0.55 - out * h * flat, p - side * a * 0.55 - out * h * flat])
            cols.append(col(u) if callable(col) else col); ws.append(w(u) if callable(w) else w)
        s.loft(rings, ws, cols)
    def mirror(s, v0, f0):
        """Copies everything added since (v0, f0) to the other side."""
        sw = lambda n: n[:-2] + ('_r' if n.endswith('_l') else '_l') if n[-2:] in ('_l', '_r') else n
        n = len(s.v); m = {}
        for i in range(v0, n):
            p = s.v[i]; m[i] = s.add((-p.x, p.y, p.z), {sw(k): x for k, x in s.w[i].items()}, s.c[i])
        for idx, uv in s.f[f0:len(s.f)]: s.f.append((tuple(m[i] for i in reversed(idx)), uv))
    def mark(s): return len(s.v), len(s.f)

def to_object(b, name, subdiv=0):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in b.v], [], [f[0] for f in b.f]); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap')
    for poly, (idx, uv) in zip(me.polygons, b.f):
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; p = b.v[vi]
            ca.data[li].color = (1, 1, 1, 1) if uv else (*b.c[vi], 1)
            uvl.data[li].uv = uv(p) if uv else (0.03, 0.02)
    for i, w in enumerate(b.w):
        t = sum(w.values()) or 1
        for bn, x in w.items():
            if x / t > 0.002: (ob.vertex_groups.get(bn) or ob.vertex_groups.new(name=bn)).add([i], x / t, 'REPLACE')
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    if subdiv:
        bpy.context.view_layer.objects.active = ob; m = ob.modifiers.new('s', 'SUBSURF'); m.levels = subdiv
        bpy.ops.object.modifier_apply(modifier='s')
    return ob

def frame(d):
    """Two unit vectors at right angles to d."""
    d = V(d).normalized(); a = V((0, 0, 1)) if abs(d.z) < 0.9 else V((1, 0, 0)); u = d.cross(a).normalized(); return u, d.cross(u).normalized()
def ring_d(c, d, r, n=6, ex=2.0, u=None, rv=None):
    """Ring around direction d; u fixes where it starts, rv squashes the second axis."""
    d = V(d).normalized()
    if u is None: u, v = frame(d)
    else: u = V(u).normalized(); v = d.cross(u).normalized()
    return [V(c) + u * (r * sup(cos(tau * i / n), ex)) + v * ((rv or r) * sup(sin(tau * i / n), ex)) for i in range(n)]
def rod(b, p0, p1, r, w, col, n=6, r1=None):
    d = V(p1) - V(p0); b.loft([ring_d(p0, d, r, n), ring_d(p1, d, r if r1 is None else r1, n)], w, col)
def blade(b, w, grip, fwd, up, length, wid, col, edge, hcol, gcol, handle=0.17, guard=0.055, curve=0.0, thick=0.008, n=8, back=0.55):
    """A sword: grip is the middle of the fist, fwd the way the blade points, up the side of its cutting edge."""
    g, f, u = V(grip), V(fwd).normalized(), V(up).normalized(); s = f.cross(u).normalized()
    rod(b, g - f * handle * 0.45, g + f * handle * 0.55, 0.013, w, hcol)
    g0 = g + f * handle * 0.55
    b.loft([[c + u * guard, c + s * 0.014, c - u * guard, c - s * 0.014] for c in (g0, g0 + f * 0.02)], w, gcol)
    rings = []
    for k in range(n + 1):
        t = k / n; c = g0 + f * (0.02 + length * t) + u * (curve * length * t * t); ww = wid * (1 - t ** 4 * 0.9) + 0.002; th = thick * (1 - t ** 3 * 0.8)
        rings.append([c + u * ww, c + s * th, c - u * ww * back, c - s * th])
    b.loft(rings, w, [[edge, col, col, col]] * (n + 1))

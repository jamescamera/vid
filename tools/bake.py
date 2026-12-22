"""Bake game-sized assets out of the Squirrel View generators.

    python bake.py SQUIRREL_VIEW_DIR BUILD_DIR OUT_DIR [textures|meshes|audio ...]

SQUIRREL_VIEW_DIR is a checkout of github.com/Zambrini/squirrel-view-opus-5-6. Its film-sized textures and meshes must already be in
BUILD_DIR/tex and BUILD_DIR/geo (bake.sh does that). None of that project's code is copied here: its modules are imported and called.
Everything written is y-up, metres.
"""
import json, os, subprocess, sys
import numpy as np

SRC, BUILD, OUT = (os.path.abspath(p) for p in sys.argv[1:4])
JOBS = sys.argv[4:] or ['textures', 'meshes', 'audio']
sys.path.insert(0, SRC + '/src')
TEX, GEO = BUILD + '/tex', BUILD + '/geo'
os.makedirs(OUT, exist_ok=True)


def load_module(name, *argv):
    """Those modules read sys.argv when imported."""
    old, sys.argv = sys.argv, [name, *argv]
    try:
        return __import__(name)
    finally:
        sys.argv = old


def yup(v):
    return np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)


# ------------------------------------------------------------------ textures
def normal_map(h, metres_x, metres_y, amp, strength=1.0):
    """Tangent-space normals from a tiling height image in 0..1; row 0 is the top of the picture."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * amp / (2 * metres_x / h.shape[1]) * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * amp / (2 * metres_y / h.shape[0]) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * .5 + .5


def leaf_masks(shape):
    """Coverage of the oak leaf in every atlas cell."""
    import cv2
    import leafshape as LS
    H, W = shape
    m = np.zeros((H, W), np.uint8)
    t = np.linspace(0, 1, 160)
    for cell in range(8):
        pts = []
        for side in (1, -1):
            x, y = LS.planform(t, np.full_like(t, side * .985), 0)
            pts.append(np.stack(LS.atlas_uv(x, y, cell), -1)[::side])
        cv2.fillPoly(m, [np.round(np.concatenate(pts) * [W, -H] + [0, H]).astype(np.int32)], 255, cv2.LINE_AA)
        a = np.array(LS.atlas_uv(np.array([-.13, .1]), np.zeros(2), cell)).T * [W, -H] + [0, H]
        cv2.line(m, tuple(map(int, a[0])), tuple(map(int, a[1])), 255, max(2, W // 340), cv2.LINE_AA)
    return m


def bleed(rgb, mask, n=24):
    """Push leaf colour outwards so mipmaps have no fringe."""
    import cv2
    a = (mask > 200).astype(np.float32)
    acc, w = rgb.astype(np.float32) * a[..., None], a.copy()
    for _ in range(n):
        b, bw = cv2.blur(acc, (5, 5)), cv2.blur(w, (5, 5))
        fill = (w < .5) & (bw > 1e-4)
        acc[fill] = (b / np.maximum(bw, 1e-4)[..., None])[fill]
        w[fill] = 1
    acc[w < .5] = (rgb[mask > 200].mean(0))
    return acc


def clusters(leafcol, mask, size=512, seed=3):
    """2 x 2 atlas of leafy twigs seen flat on: what far crowns are made of."""
    import cv2
    g = np.random.default_rng(seed)
    ch, cw = mask.shape[0] // 2, mask.shape[1] // 4
    sheet, alpha = np.zeros((size * 2, size * 2, 3), np.float32), np.zeros((size * 2, size * 2), np.float32)
    palette = [((0, 1, 1), 0), ((0, 0, 1, 2), 1), ((0, 2, 2, 3), 2), ((2, 3, 3, 4), 3)]
    for cells, k in palette:
        img, al = np.zeros((size, size, 3), np.float32), np.zeros((size, size), np.float32)
        n = 74
        for i in range(n):
            depth = i / n
            r = size * .37 * np.sqrt(g.random()); th = g.uniform(0, 6.283)
            c = np.array([size / 2 + r * np.cos(th), size / 2 + r * np.sin(th)])
            cell = int(g.choice(cells)); cx, cy = cell % 4, 1 - cell // 4
            lc = leafcol[cy * ch:(cy + 1) * ch, cx * cw:(cx + 1) * cw]; lm = mask[cy * ch:(cy + 1) * ch, cx * cw:(cx + 1) * cw]
            s = size * g.uniform(.20, .29) / cw; a = np.degrees(th) + g.normal(0, 42); sq = g.uniform(.55, 1.)
            M = cv2.getRotationMatrix2D((cw * .35, ch / 2), -a, s); M[:, 1] *= 1
            M = M @ np.array([[1, 0, 0], [0, sq, ch / 2 * (1 - sq)], [0, 0, 1]]); M[:, 2] += c - [cw * .35, ch / 2]
            q = cv2.warpAffine(lc, M, (size, size), flags=cv2.INTER_AREA); qm = cv2.warpAffine(lm, M, (size, size), flags=cv2.INTER_AREA).astype(np.float32) / 255
            q = q.astype(np.float32) * (.46 + .62 * depth) * g.uniform(.85, 1.15)
            img = img * (1 - qm[..., None]) + q * qm[..., None]; al = al + (1 - al) * qm
        y, x = (k // 2) * size, (k % 2) * size
        sheet[y:y + size, x:x + size] = bleed(img / np.maximum(al, 1e-3)[..., None], (al * 255).astype(np.uint8), 40); alpha[y:y + size, x:x + size] = al
    return sheet, alpha


def textures():
    import cv2
    rd = lambda n: cv2.imread(f'{TEX}/{n}.png', -1)
    sz = lambda im, w, h: cv2.resize(im, (w, h), interpolation=cv2.INTER_AREA)
    def wr(name, im, q=84):
        cv2.imwrite(f'{OUT}/{name}.webp', np.clip(im, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q])
    f16 = lambda im: im.astype(np.float32) / 65535
    wr('bark_col', sz(rd('bark_col'), 1024, 2048), 82)
    h = sz(f16(rd('bark_full')), 1024, 2048)
    wr('bark_nrm', normal_map(h, .96, 1.75, .034)[..., ::-1] * 255, 88)
    cv2.imwrite(f'{OUT}/bark_h.png', (sz(h, 256, 512) * 255).astype(np.uint8))
    d = sz(f16(rd('bark_micro_h')), 512, 512); n = normal_map(d, .12, .11, .0016) * 255
    wr('bark_micro', np.stack([sz(rd('bark_micro_v'), 512, 512), n[..., 1], n[..., 0]], -1), 84)
    wr('humus_col', sz(rd('humus_col'), 1024, 1024), 82)
    wr('humus_nrm', normal_map(sz(f16(rd('humus_h')), 1024, 1024), 1., 1., .02)[..., ::-1] * 255, 84)
    lc = sz(rd('leaf_col'), 2048, 640); m = leaf_masks((640, 2048))
    c, a = clusters(lc, m)
    vein = sz(rd('leaf_vein'), 2048, 640).astype(np.float32)[..., None] / 255
    flat = bleed(lc, m); wr('leaf', np.dstack([flat * (1 + .16 * vein), m]), 86)
    wr('cluster', np.dstack([c, a * 255]), 82)
    print('textures', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT) if f.endswith(('webp', 'png'))) // 1024, 'KB')


# ------------------------------------------------------------------ meshes
class Pack:
    """assets.bin + assets.json: plain little-endian arrays, positions quantised to the bounding box."""
    def __init__(s): s.blob, s.meta = bytearray(), {}
    def raw(s, a, kind):
        a = np.ascontiguousarray(a, dtype=kind)
        while len(s.blob) % 4: s.blob.append(0)
        o = len(s.blob); s.blob += a.tobytes(); return [o, int(a.size), np.dtype(kind).name]
    def mesh(s, name, v, f, uv=None, c=None, rgb=None):
        f = np.asarray(f); f = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]) if f.shape[1] == 4 else f
        used, f = np.unique(f, return_inverse=True); f = f.reshape(-1, 3); v = np.asarray(v, float)[used]
        lo, hi = v.min(0), v.max(0); ext = np.maximum(hi - lo, 1e-6)
        m = dict(n=len(v), lo=lo.tolist(), ext=ext.tolist(), p=s.raw(np.round((v - lo) / ext * 65535), np.uint16), i=s.raw(f, np.uint16 if len(v) < 65536 else np.uint32))
        if uv is not None: m['uv'] = s.raw(np.asarray(uv)[used], np.float32)
        if c is not None: m['c'] = s.raw(np.clip(np.asarray(c)[used], 0, 1) * 255, np.uint8)
        if rgb is not None: m['rgb'] = s.raw(np.clip(np.asarray(rgb)[used], 0, 1) * 255, np.uint8)
        s.meta[name] = m; return len(f)
    def data(s, name, a, kind=np.float32): s.meta[name] = dict(shape=list(np.shape(a)), a=s.raw(a, kind))
    def write(s):
        open(OUT + '/assets.bin', 'wb').write(s.blob); json.dump(s.meta, open(OUT + '/assets.json', 'w'), separators=(',', ':')); print('assets.bin', len(s.blob) // 1024, 'KB')


def part(file, k):
    d = np.load(f'{GEO}/{file}.npz'); return {q: d[f'{k}_{q}'] for q in ('v', 'f', 'uv', 'c')}


def simplify(v, f, target):
    import fast_simplification as fs
    f = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]) if f.shape[1] == 4 else f
    _, first, inv = np.unique(np.round(v / 1e-6).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    w, g = v[first], inv.reshape(-1)[f]; g = g[(g[:, 0] != g[:, 1]) & (g[:, 1] != g[:, 2]) & (g[:, 0] != g[:, 2])]
    if len(g) <= target: return w, g
    a, b = fs.simplify(w.astype(np.float32), g.astype(np.int32), target_count=int(target)); return a.astype(float), b


def lowtube(P, r, sides, step):
    from meshlib import tube
    u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; x = np.linspace(0, u[-1], max(2, int(u[-1] / step) + 1))
    return tube(np.stack([np.interp(x, u, P[:, i]) for i in range(3)], 1), np.interp(x, u, r), sides, 1 / 1.75, 1)


def meshes():
    from scipy.spatial import cKDTree
    import meshlib as ML, leafshape as LS
    pk = Pack(); GT = load_module('geo_trees', GEO)

    # leaf card: four triangles folded on the midrib, cut out by the texture
    def card(v=0, cell=0, rows=1, cols=2, fold=.25, curl=.6, *_, **k):
        x = np.linspace(LS.X0 + .005, LS.X1 - .005, 3); y = np.array([-LS.YR, 0, LS.YR]) * .99; X, Y = np.meshgrid(x, y, indexing='ij'); uv = np.stack(LS.atlas_uv(X, Y, cell), -1).reshape(-1, 2)
        return dict(v=np.stack([X, Y * .96, .28 * np.abs(Y) - .25 * np.clip(curl, 0, .8) * X * X], -1).reshape(-1, 3), f=ML.grid_faces(3, 3), uv=uv, c=np.full(9, k.get('tint', 0.)))
    GT.leaf = card
    for i in range(6):
        w, l = GT.spray(60 + i, L=.34 + .05 * (i % 4), n2=5 + i % 3, cells=(0, 1, 2, 3), cw=(.52, .18, .22, .08) if i < 4 else (.15, .1, .4, .35))
        pk.mesh(f'sprayL{i}', yup(l['v']), l['f'], l['uv'], l['c'])
        v, f = simplify(w['v'], w['f'], 110); pk.mesh(f'sprayW{i}', yup(v), f)

    # forest oaks: the wood as light tubes, the leaves as centres for leaf-cluster cards
    far = ML.leaf(0, 0, 1, 1, .22, .5, .25, .15, 0, petiole=False)
    spec = dict(oakA=dict(seed=11, sec=13, tw=3, nl=3), oakB=dict(seed=23, H=19, r=.31, crown=7.5, prim=28, plen=(2.6, 4.8), sec=13, tw=3, nl=3), oakC=dict(seed=37, H=15, r=.20, crown=4.5, prim=24, plen=(2.0, 3.6), sec=12, tw=3, nl=3),
                bush=dict(seed=43, H=4.2, r=.030, crown=.7, prim=17, plen=(.8, 1.5), sec=7, slen=(.3, .6), tw=4, tlen=(.12, .25), nl=3, leaf_size=.085, rise=.15, lean=.04))
    for name, a in spec.items():
        a = dict(a); _, lv, S = GT.tree(a.pop('seed'), tpl=far, **a); small = name == 'bush'
        T = [lowtube(p, r, 9 if j == 0 else 5 if r[0] > .035 else 3, .9 if j == 0 else .5 if not small else .3) for j, (p, r, *_) in enumerate(S) if r[0] > (.004 if small else .026)]; m = ML.merge(T)
        n = pk.mesh(name + 'W', yup(m['v']), m['f'], m['uv'])
        c = lv['v'].reshape(-1, len(far['v']), 3).mean(1); q = .34 if small else .80; _, inv, cnt = np.unique(np.floor(c / q).astype(int), axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1)
        ce = np.stack([np.bincount(inv, c[:, i]) for i in range(3)], 1) / cnt[:, None]; keep = cnt >= max(1, np.median(cnt) * .35); ce = ce[keep]
        pk.data(name + 'C', yup(ce)); P, r = S[0][:2]; pk.data(name + 'S', np.column_stack([yup(P), r])); print(name, 'wood tris', n, 'clusters', len(ce))

    def thin(d, share, grow, seed=0):                                                        # fewer, broader leaflets
        V = d['v'][d['f']]; k = np.random.default_rng(seed).permutation(len(V))[:int(len(V) * share)]; ce = V.mean(1, keepdims=True); V = (V - ce) * grow + ce
        return yup(V[k].reshape(-1, 3)), np.arange(len(k) * 4).reshape(-1, 4), d['uv'][d['f']][k].reshape(-1, 2), d['c'][d['f']][k].reshape(-1)
    for i in range(4): d = part('fern', f'F{i}'); pk.mesh(f'fern{i}', yup(d['v']), d['f'], d['uv'], d['c']); pk.mesh(f'fernF{i}', *thin(d, .2, 2.1, i))
    for i in range(5): d = part('sorrel', f'S{i}'); pk.mesh(f'sorrel{i}', yup(d['v']), d['f'], d['uv'], d['c'])
    for i in range(3):                                                                       # one leaflet in five, broader
        d = part('moss', f'M{i}'); V = d['v'].reshape(-1, 4, 3); k = np.random.default_rng(i).permutation(len(V))[:170]; ce = V.mean(1, keepdims=True); V = (V - ce) * [3.0, 3.0, 2.2] + ce
        pk.mesh(f'moss{i}', yup(V[k].reshape(-1, 3)), np.arange(len(k) * 4).reshape(-1, 4), d['uv'].reshape(-1, 4, 2)[k].reshape(-1, 2), d['c'].reshape(-1, 4)[k].reshape(-1))
    for i in range(4): d = part('twigs', f'W{i}'); v, f = simplify(d['v'], d['f'], 160); pk.mesh(f'twig{i}', yup(v), f)
    for i in range(2): d = part('crumbs', f'C{i}'); v, f = simplify(d['v'], d['f'], 60); pk.mesh(f'stone{i}', yup(v), f)

    def solid(name, bits):                                                                   # [(file, key, triangles, colour(v))]
        V, F, C, o = [], [], [], 0
        for file, key, n, col in bits: d = part(file, key); v, f = simplify(d['v'].astype(float), d['f'], n); V.append(v); F.append(f + o); C.append(col(v)); o += len(v)
        pk.mesh(name, yup(np.concatenate(V)), np.concatenate(F), rgb=np.concatenate(C))
    mix = lambda a, b, t: np.array(a)[None] * (1 - t[:, None]) + np.array(b)[None] * t[:, None]; un = lambda x: (x - x.min()) / (np.ptp(x) + 1e-9)
    g = np.random.default_rng(1)
    nut = lambda v: mix((.42, .17, .05), (.80, .47, .17), np.clip(un(v[:, 2]) * .9 + .12 * np.sin(np.arctan2(v[:, 1], v[:, 0]) * 9), 0, 1)); cup = lambda v: mix((.25, .17, .10), (.62, .49, .33), np.clip(un(np.hypot(v[:, 0], v[:, 1])) + g.normal(0, .12, len(v)), 0, 1))
    solid('acorn', [('acorn', 'nut', 700, nut), ('acorn', 'cup', 2200, cup), ('acorn', 'stalk', 60, lambda v: mix((.25, .17, .1), (.3, .2, .1), un(v[:, 2])))])
    solid('fly', [('shroom', 'acap', 200, lambda v: mix((.55, .05, .02), (.78, .13, .03), un(v[:, 2]))), ('shroom', 'awart', 260, lambda v: mix((.85, .8, .68), (.95, .92, .84), un(v[:, 2]))), ('shroom', 'agill', 120, lambda v: mix((.75, .7, .58), (.9, .86, .76), un(v[:, 2]))), ('shroom', 'astem', 90, lambda v: mix((.7, .64, .52), (.92, .88, .78), un(v[:, 2])))])
    for i in range(2): solid(f'bell{i}', [('shroom', f'mycap{i}', 260, lambda v: mix((.32, .2, .12), (.62, .46, .3), un(v[:, 2]))), ('shroom', f'mystem{i}', 90, lambda v: mix((.35, .25, .18), (.6, .5, .4), un(v[:, 2])))])

    # forelimb: light skin, claws and fur ribbons on the original 18-bone rig, and a set of baked bone poses
    from pawpose import Paw, frame, flexes, elbow_ik
    d = dict(np.load(GEO + '/paw.npz')); P = Paw(GEO + '/paw.npz', 1); V, W = P.V, P.W; tree = cKDTree(V)
    def bind(w): b = np.argsort(-w, 1)[:, :3]; q = np.take_along_axis(w, b, 1); return b, q / q.sum(1, keepdims=True)
    v, f = simplify(V, P.F, 3600); _, i = tree.query(v); b, w = bind(W[i]); f = np.asarray(f)
    pk.data('pawV', v); pk.data('pawF', f, np.uint16); pk.data('pawB', b, np.uint8); pk.data('pawW', w)
    c = np.zeros((len(P.CV), 18)); c[np.arange(len(c)), P.CB] = 1
    pk.data('clawV', P.CV); pk.data('clawF', np.concatenate([P.CF[:, [0, 1, 2]], P.CF[:, [0, 2, 3]]]), np.uint16); pk.data('clawB', P.CB, np.uint8); pk.data('clawC', P.CC)
    L = P._tri(V, P.F, P.ti); root = (V[P.F[P.ti]] * P.ba[..., None]).sum(1); pts = root[:, None] + np.einsum('nki,nij->nkj', P.loc, L); g = np.random.default_rng(9)
    k = g.permutation(len(root))[:5200]; _, i = tree.query(root[k]); b, w = bind(W[i])
    pk.data('furP', pts[k]); pk.data('furB', b, np.uint8); pk.data('furW', w); pk.data('furH', np.stack([P.hx[k], P.hz[k], P.hue[k]], 1))
    # poses in the head's frame: x ahead, y left, z up, eye at 0; paw = left. (wrist, digits' direction, back of hand, shape)
    mm = 1e-3; sh = np.array([-6, 27, -50]) * mm
    KEY = dict(
        run=[((86, 20, -44), (1, -.05, -.10), (0, 0, 1), 'press'), ((70, 21, -50), (1, -.05, -.05), (0, 0, 1), 'press'), ((50, 22, -53), (1, -.05, -.18), (.2, 0, 1), 'press'), ((32, 23, -53), (1, -.05, -.7), (.7, 0, .8), 'hook'),
             ((26, 24, -46), (.7, -.1, -1), (1, 0, .6), 'tuck'), ((40, 24, -36), (.8, -.1, -.7), (.8, 0, .8), 'tuck'), ((64, 23, -31), (1, -.08, -.1), (.2, 0, 1), 'relax'), ((82, 21, -35), (1, -.05, .08), (0, 0, 1), 'reach')],
        fly=[((92, 26, -26), (1, .12, .10), (0, .1, 1), 'reach')], land=[((84, 27, -46), (1, .1, -.02), (0, .1, 1), 'land')], rest=[((78, 22, -52), (1, -.06, -.08), (0, 0, 1), 'press')],
        crouch=[((62, 24, -40), (1, -.04, -.1), (0, 0, 1), 'hook')], hold=[((58, 17, -32), (.75, -.62, .25), (.35, .75, .55), 'grip')], hide=[((24, 26, -74), (1, 0, -.3), (0, 0, 1), 'tuck')])
    names, M = [], []
    for n, ks in KEY.items():
        for j, (wr, x, z, sh_) in enumerate(ks):
            wr = np.array(wr) * mm; x = np.array(x, float); x /= np.linalg.norm(x); A, t = P.bones(wr, frame(x, np.array(z, float)), elbow_ik(sh, wr, np.array([-.35, .75, -.9])), *flexes(sh_), sh); names.append(f'{n}{j}'); M.append(np.concatenate([A, t[..., None]], 2))
    pk.data('poses', np.array(M)); pk.meta['poseNames'] = names; pk.write()


# ------------------------------------------------------------------ sound
def audio():
    n = 900; os.makedirs(BUILD + '/stub/src', exist_ok=True); os.makedirs(BUILD + '/stub/build', exist_ok=True)
    # The synth reads the film's baked performance on import. We only want its instruments, so it gets a listener who stands still outdoors.
    R = np.zeros((n, 3, 3, 3)); R[:] = np.array([[0, 0, -1.], [-1, 0, 0], [0, 1, 0]]); eye = np.zeros((n, 3, 3)); eye[..., 0] = 1.; eye[..., 2] = 1.5; T = np.arange(n) / 30.
    track = dict(eye=eye, R=R, tau=np.repeat(T[:, None], 3, 1), slow=np.ones((n, 3)), steps=np.array([[29.9, 0.]])); real = np.load
    np.load = lambda p, *a, **k: track if str(p).endswith('track.npz') else real(p, *a, **k)
    try: A = load_module('audio')
    finally: np.load = real
    SR = A.SR; mono = lambda x: x if x.ndim == 1 else x.mean(1); clips = {}
    def add(name, x, peak=.8, fade=.01):
        x = mono(np.asarray(x, float)); k = int(fade * SR); x = x.copy(); x[-k:] *= np.linspace(1, 0, k); clips[name] = x / np.abs(x).max() * peak
    g = A.rng(42)
    for i in range(5): add(f'bark{i}', A.claws(g)); add(f'leaf{i}', A.crunch(g))
    for i in range(4): add(f'moss{i}', A.moss(g))
    for i in range(3): add(f'nut{i}', A.shell(g)); add(f'drop{i}', A.shell(g, True))
    z = np.linspace(0, 1, int(1.2 * SR)); add('rustle', A.rustle(1.2, g, dens=1.5) * (1 - z) ** 1.8)
    x = np.zeros(int(.7 * SR)); q = np.arange(len(x)) / SR; x += np.sin(2 * np.pi * np.cumsum(58 + 92 * np.exp(-q / .035)) / SR) * np.exp(-q / .085); A.put(x, 0, A.burst(.3, 90, 900, g, .001, .035), .3); [A.put(x, a, A.claws(g, 1.3), .35) for a in (0, .02, .05)]; add('land', x)
    d = int(.55 * SR); add('whoosh', A.noise(d, 5, A.band(260, 1700, 1)) * A.hump(d, .3, .6) ** 1.5, .7)
    for i, fn in enumerate((A.robin, A.tit, A.chaffinch, A.nuthatch, A.goldcrest, A.pigeon, A.drum)):
        o = np.zeros(int(4.2 * SR)); [A.put(o, a, s) for a, s in fn(A.rng(60 + i))]; e = np.nonzero(np.abs(o) > 1e-4)[0][-1] + int(.05 * SR); add(f'bird{i}', o[:e], .7)
    h = mono(A.raptor()); s = lambda a, b: h[int(a * SR):int(b * SR)]; add('jay', s(21.30, 21.95), .7, .05); add('hawk', s(22.45, 24.1), .85, .25)
    h = mono(A.heart()); add('heart', h[int(21.51 * SR):int(21.83 * SR)], .9, .03); h = mono(A.breath()); add('sniff', h[int(1.70 * SR):int(2.12 * SR)], .5, .02)
    amb = A.ambience(); L = int(20 * SR); F = int(2 * SR); a = amb[int(2 * SR):int(2 * SR) + L + F].copy(); w = np.linspace(0, 1, F)[:, None]; a[:F] = a[:F] * np.sqrt(w) + a[L:] * np.sqrt(1 - w); a = a[:L]; a *= .5 / np.abs(a).max()
    sheet, idx, o = [], {}, 0
    for k, x in clips.items(): pad = np.zeros(int(.12 * SR)); idx[k] = [round(o / SR, 4), round(len(x) / SR, 4)]; sheet += [x, pad]; o += len(x) + len(pad)
    def mp3(name, x, kbps):
        ch = 1 if x.ndim == 1 else x.shape[1]; raw = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{OUT}/{name}.mp3'], input=raw, check=True)
    mp3('sfx', np.concatenate(sheet), 96); mp3('forest', a, 96); json.dump(idx, open(OUT + '/sfx.json', 'w')); print('audio', {f: os.path.getsize(f'{OUT}/{f}') // 1024 for f in ('sfx.mp3', 'forest.mp3')}, 'KB')


for j in JOBS: dict(textures=textures, meshes=meshes, audio=audio)[j]()

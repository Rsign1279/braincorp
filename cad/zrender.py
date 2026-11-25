"""Tiny dependency-free (numpy only) z-buffer renderer for the mini-cart previews.
Orthographic view; triangles are point-splatted densely into a depth buffer (no GL needed on the box),
then shaded (Lambert + ambient) and outlined where depth jumps. Matplotlib only adds the title."""
import numpy as np

def _view_basis(elev, azim):
    e, a = np.radians(elev), np.radians(azim)
    fwd = -np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])   # camera looks along fwd
    right = np.cross(fwd, [0, 0, 1.0]); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return right, up, fwd

def render_rgb(meshes, elev=24, azim=-60, width=1200, height=820, margin=0.06, outline=True, seed=0):
    """meshes: list of (trimesh, '#rrggbb'). Returns HxWx3 float image."""
    from matplotlib.colors import to_rgb
    right, up, fwd = _view_basis(elev, azim)
    allv = np.vstack([m.vertices for m, _ in meshes])
    u, v = allv @ right, allv @ up
    span = max((u.max() - u.min()) / (width * (1 - 2 * margin)), (v.max() - v.min()) / (height * (1 - 2 * margin)))
    s = 1.0 / span; uc, vc = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2
    zbuf = np.full(width * height, np.inf, dtype=np.float32)
    rgb = np.ones((width * height, 3), dtype=np.float32)
    light = 0.55 * -fwd + 0.45 * np.array([0.3, -0.5, 0.8]); light /= np.linalg.norm(light)
    rng = np.random.default_rng(seed)
    batches = []
    for m, color in meshes:
        tri = m.vertices[m.faces]
        n = m.face_normals.copy()
        front = (n @ fwd) < 1e-6                                     # back-face culling (closed meshes)
        tri, n = tri[front], n[front]
        shade = 0.35 + 0.65 * np.clip(n @ light, 0, 1)
        col = np.clip(np.array(to_rgb(color))[None, :] * shade[:, None], 0, 1).astype(np.float32)
        P = np.stack([(tri @ right - uc) * s + width / 2, -(tri @ up - vc) * s + height / 2, tri @ fwd], axis=-1)
        e1, e2 = P[:, 1, :2] - P[:, 0, :2], P[:, 2, :2] - P[:, 0, :2]
        n1 = np.ceil(np.linalg.norm(e1, axis=1) / 0.6).astype(np.int64) + 1   # stratified grid, <=0.6 px steps
        n2 = np.ceil(np.linalg.norm(e2, axis=1) / 0.6).astype(np.int64) + 1
        cnt = (n1, n2)
        batches.append((P, col, cnt))
    passes = []
    for P, col, (n1, n2) in batches:                                # pass 1: depth
        tot = n1 * n2
        it_all = np.repeat(np.arange(len(P)), tot)
        start = np.repeat(np.cumsum(tot) - tot, tot)
        k_all = np.arange(len(it_all)) - start
        for c0 in range(0, len(it_all), 3_000_000):
            it = it_all[c0:c0 + 3_000_000]; k = k_all[c0:c0 + 3_000_000]
            b = (k // n2[it]) / np.maximum(n1[it] - 1, 1); c = (k % n2[it]) / np.maximum(n2[it] - 1, 1)
            keep = b + c <= 1.0 + 1e-9
            it, b, c = it[keep], b[keep].astype(np.float32), c[keep].astype(np.float32); a = 1 - b - c
            T = P[it]
            q = T[:, 0] * a[:, None] + T[:, 1] * b[:, None] + T[:, 2] * c[:, None]
            x = q[:, 0].astype(int); y = q[:, 1].astype(int)
            ok = (x >= 0) & (x < width) & (y >= 0) & (y < height)
            pix = (y[ok] * width + x[ok]); d = q[ok, 2].astype(np.float32)
            o = np.argsort(-d, kind="stable"); pix, d, cc = pix[o], d[o], col[it[ok]][o]   # far first, near wins
            w = d < zbuf[pix]
            zbuf[pix[w]] = d[w]; rgb[pix[w]] = cc[w]
    img = rgb.reshape(height, width, 3)
    if outline:
        z = zbuf.reshape(height, width).copy(); bg = ~np.isfinite(z); z[bg] = z[~bg].max() + 50 if (~bg).any() else 0
        dz = np.maximum(np.abs(np.diff(z, axis=0, prepend=z[:1])), np.abs(np.diff(z, axis=1, prepend=z[:, :1])))
        edge = dz > max(1.5, 12 * span)                              # depth jump >= 1.5 mm or ~12 px worth
        img[edge] *= 0.35
    return img

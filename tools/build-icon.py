#!/usr/bin/env python3
"""Icona di Opifex: i tre anelli come tubi di metallo anodizzato, su fondo chiaro con ombra morbida.
Uso: python3 tools/build-icon.py   (scrive le PNG in public/)"""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = 1024  # disegno grande, poi riduco: bordi morbidi

# (raggio, frazione dell'arco, colore base) - stessi colori dell'app: critico, importante, normale
RINGS = [
    (0.335, 0.80, (255, 61, 165)),
    (0.237, 0.68, (255, 176, 32)),
    (0.139, 0.58, (61, 214, 255)),
]
W = 0.043  # mezza larghezza del tubo (in frazione del lato)


def env(rz, ry):
    """Ambiente riflesso: cielo chiaro in alto, orizzonte scuro, pavimento medio (aspetto cromato)."""
    t = ry  # -1 basso .. 1 alto
    sky = 0.80 + 0.20 * np.clip(t, 0, 1)
    horizon = 0.18 + 0.25 * np.abs(t) ** 0.5
    floor = 0.45 + 0.15 * np.clip(-t, 0, 1)
    v = np.where(t > 0.12, sky, np.where(t > -0.10, horizon, floor))
    # bordo dell'orizzonte netto ma non a gradino
    v = np.where(np.abs(t - 0.12) < 0.04, (sky + horizon) / 2, v)
    return v * (0.6 + 0.4 * np.clip(rz, 0, 1))


def render(size, maskable=False):
    s = N
    scale = 0.80 if maskable else 1.0
    y, x = np.mgrid[0:s, 0:s].astype(np.float32)
    x = (x + 0.5) / s - 0.5
    y = (y + 0.5) / s - 0.5
    y = y + 0.015  # tutto un filo piu' in alto, l'ombra va sotto
    x, y = x / scale, y / scale
    r = np.hypot(x, y)
    ang = (np.arctan2(x, -y)) % (2 * np.pi)  # 0 in alto, senso orario

    # sfondo: bianco caldo che sfuma appena verso il grigio perla in basso
    yy = np.mgrid[0:s, 0:s][0] / s
    bg = np.stack([248 - 14 * yy, 249 - 12 * yy, 251 - 8 * yy], -1)
    img = bg.astype(np.float32)

    cover = np.zeros((s, s), np.float32)
    col = np.zeros((s, s, 3), np.float32)
    groove = np.zeros((s, s), np.float32)
    for R, frac, base in RINGS:
        end = frac * 2 * np.pi
        inside = ang <= end
        # punti di partenza e fine dell'arco (tappi tondi)
        p0 = np.array([0.0, -R])
        p1 = np.array([R * np.sin(end), -R * np.cos(end)])
        d_arc = np.abs(r - R)
        dx_arc = np.where(r > 0, x / np.maximum(r, 1e-6), 0) * (r - R)
        dy_arc = np.where(r > 0, y / np.maximum(r, 1e-6), 0) * (r - R)
        d0 = np.hypot(x - p0[0], y - p0[1])
        d1 = np.hypot(x - p1[0], y - p1[1])
        use0 = d0 < d1
        dcap = np.where(use0, d0, d1)
        dxc = np.where(use0, x - p0[0], x - p1[0])
        dyc = np.where(use0, y - p0[1], y - p1[1])
        d = np.where(inside, d_arc, dcap)
        dx = np.where(inside, dx_arc, dxc)
        dy = np.where(inside, dy_arc, dyc)
        # binario inciso sotto all'anello (si vede dove l'arco non arriva)
        g = np.clip(1 - np.abs(r - R) / (W * 0.75), 0, 1)
        groove = np.maximum(groove, g)

        a = np.clip((W - d) / (1.5 / s) , 0, 1)  # copertura con antialias
        h = np.sqrt(np.clip(W * W - d * d, 0, None))
        nx, ny, nz = dx / W, dy / W, h / W
        # luce in alto a sinistra
        L = np.array([-0.45, -0.6, 0.66]); L = L / np.linalg.norm(L)
        diff = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
        # profilo del metallo lungo la sezione del tubo (u: -1 lato interno, +1 esterno):
        # una lama di luce netta, una zona scura, un riflesso secondario: alluminio anodizzato
        ux, uy = np.where(r > 0, x / np.maximum(r, 1e-6), 0), np.where(r > 0, y / np.maximum(r, 1e-6), 0)
        u = np.clip((dx * ux + dy * uy) / W, -1, 1)
        prof = (
            0.80
            + 0.55 * np.exp(-((u + 0.38) / 0.16) ** 2)
            - 0.30 * np.exp(-((u - 0.18) / 0.22) ** 2)
            + 0.30 * np.exp(-((u - 0.70) / 0.12) ** 2)
            - 0.25 * np.clip(np.abs(u) - 0.85, 0, 1) / 0.15
        )
        Hx, Hy, Hz = L[0], L[1], L[2] + 1
        hn = np.sqrt(Hx * Hx + Hy * Hy + Hz * Hz)
        spec = np.clip((nx * Hx + ny * Hy + nz * Hz) / hn, 0, 1) ** 90
        b = np.array(base, np.float32) / 255
        light = 0.62 + 0.45 * diff
        metal = b[None, None, :] * (prof * light)[..., None] * 1.05
        # i riflessi dei metalli colorati tendono al bianco
        white = np.clip(prof - 1.05, 0, 1) * 1.2 + 0.95 * spec
        metal = metal * (1 - white[..., None]) + white[..., None]
        m = a > cover
        col = np.where(m[..., None], np.clip(metal, 0, 1) * 255, col)
        cover = np.maximum(cover, a)

    # binari: leggermente incavati nel fondo
    gshade = groove ** 1.5
    img = img * (1 - 0.10 * gshade[..., None])

    # ombra morbida degli anelli, spostata in basso
    sh = Image.fromarray((cover * 255).astype(np.uint8)).resize((s // 4, s // 4), Image.BILINEAR)
    sh = sh.filter(ImageFilter.GaussianBlur(s / 4 * 0.025))
    sh = np.asarray(sh.resize((s, s), Image.BILINEAR), np.float32) / 255
    sh = np.roll(sh, int(s * 0.028), axis=0)
    img = img * (1 - 0.22 * sh[..., None])
    # ombra di contatto, piu' stretta e scura
    sh2 = Image.fromarray((cover * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s * 0.006))
    sh2 = np.roll(np.asarray(sh2, np.float32) / 255, int(s * 0.008), axis=0)
    img = img * (1 - 0.18 * sh2[..., None])

    img = img * (1 - cover[..., None]) + col * cover[..., None]
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), 'RGB')
    return out.resize((size, size), Image.LANCZOS)


if __name__ == '__main__':
    pub = os.path.join(ROOT, 'public')
    big = render(512)
    for size, name in [(512, 'icon-512.png'), (192, 'icon-192.png'), (180, 'apple-touch-icon.png'), (32, 'favicon.png')]:
        (big if size == 512 else big.resize((size, size), Image.LANCZOS)).save(os.path.join(pub, name))
    render(512, maskable=True).save(os.path.join(pub, 'icon-maskable-512.png'))
    print('icone scritte in public/')

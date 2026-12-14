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


def render(size, maskable=False, scale=None):
    s = N
    scale = scale or (0.80 if maskable else 1.0)
    y, x = np.mgrid[0:s, 0:s].astype(np.float32)
    x = (x + 0.5) / s - 0.5
    y = (y + 0.5) / s - 0.5
    y = y + 0.015  # tutto un filo piu' in alto, l'ombra va sotto
    x, y = x / scale, y / scale
    r = np.hypot(x, y)
    ang = (np.arctan2(x, -y)) % (2 * np.pi)  # 0 in alto, senso orario

    # sfondo: nero grafite, appena piu' chiaro dietro gli anelli (vignettatura morbida)
    gy, gx = np.mgrid[0:s, 0:s] / s - 0.5
    rad = np.clip(np.hypot(gx, gy + 0.03) / 0.72, 0, 1)
    v = 30 * (1 - rad) ** 1.6 + 6
    bg = np.stack([v, v * 1.04 + 1, v * 1.12 + 2], -1)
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
    # binario inciso: un filo piu' chiaro del fondo, con il bordo interno in ombra
    img = img + 16 * gshade[..., None]

    # ombra morbida degli anelli, spostata in basso
    sh = Image.fromarray((cover * 255).astype(np.uint8)).resize((s // 4, s // 4), Image.BILINEAR)
    sh = sh.filter(ImageFilter.GaussianBlur(s / 4 * 0.025))
    sh = np.asarray(sh.resize((s, s), Image.BILINEAR), np.float32) / 255
    sh = np.roll(sh, int(s * 0.028), axis=0)
    img = img * (1 - 0.5 * sh[..., None])
    # alone colorato appena accennato sotto il metallo
    glow = Image.fromarray(np.clip(col * cover[..., None], 0, 255).astype(np.uint8)).resize((s // 4, s // 4), Image.BILINEAR)
    glow = glow.filter(ImageFilter.GaussianBlur(s / 4 * 0.03)).resize((s, s), Image.BILINEAR)
    img = img + 0.22 * np.asarray(glow, np.float32)
    # ombra di contatto, piu' stretta e scura
    sh2 = Image.fromarray((cover * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s * 0.006))
    sh2 = np.roll(np.asarray(sh2, np.float32) / 255, int(s * 0.008), axis=0)
    img = img * (1 - 0.18 * sh2[..., None])

    img = img * (1 - cover[..., None]) + col * cover[..., None]
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), 'RGB')
    return out.resize((size, size), Image.LANCZOS)


def android(big):
    """Icone e splash dell'app Android (cartella android/, se esiste)."""
    res = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
    if not os.path.isdir(res):
        return
    fg = render(1024, scale=0.62)  # icona adattiva: gli anelli dentro la zona sicura
    dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
    circle = Image.new('L', (1024, 1024), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(circle).ellipse((0, 0, 1023, 1023), fill=255)
    for d, k in dens.items():
        folder = os.path.join(res, f'mipmap-{d}')
        os.makedirs(folder, exist_ok=True)
        n = round(48 * k)
        big.resize((n, n), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher.png'))
        rnd = big.resize((1024, 1024), Image.LANCZOS).convert('RGBA')
        rnd.putalpha(circle)
        rnd.resize((n, n), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_round.png'))
        fg.resize((round(108 * k), round(108 * k)), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_foreground.png'))
        # icona piccola delle notifiche: tre archi bianchi su trasparente (24 dp)
        nfold = os.path.join(res, f'drawable-{d}')
        os.makedirs(nfold, exist_ok=True)
        stat_icon(round(24 * k)).save(os.path.join(nfold, 'ic_stat_opifex.png'))
    with open(os.path.join(res, 'values', 'ic_launcher_background.xml'), 'w') as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B0C10</color>\n</resources>\n')
    # splash (Android 11 e precedenti): fondo scuro dell'app con l'icona al centro
    rounded = big.convert('RGBA')
    mask = Image.new('L', big.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big.width - 1, big.height - 1), radius=big.width * 0.22, fill=255)
    rounded.putalpha(mask)
    for root, _, files in os.walk(res):
        if 'splash.png' in files:
            p = os.path.join(root, 'splash.png')
            w, h = Image.open(p).size
            sp = Image.new('RGB', (w, h), (7, 9, 13))
            n = int(min(w, h) * 0.28)
            ic = rounded.resize((n, n), Image.LANCZOS)
            sp.paste(ic, ((w - n) // 2, (h - n) // 2), ic)
            sp.save(p)
    print('icone Android scritte')


def stat_icon(n):
    from PIL import ImageDraw
    S = n * 8
    im = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(im)
    w = int(S * 0.085)
    for R, frac in [(0.42, 0.80), (0.29, 0.68), (0.16, 0.58)]:
        r = R * S
        box = (S / 2 - r, S / 2 - r, S / 2 + r, S / 2 + r)
        d.arc(box, -90, -90 + 360 * frac, fill=255, width=w)
        # tappi tondi
        import math
        for a in (-90, -90 + 360 * frac):
            cx = S / 2 + r * math.cos(math.radians(a)) - 0 
            cy = S / 2 + r * math.sin(math.radians(a))
            rr = w / 2 - 0.5
            cx -= 0
            # l'arco di PIL e' disegnato verso l'interno del box: centro della linea a r - w/2
            cx = S / 2 + (r - w / 2) * math.cos(math.radians(a))
            cy = S / 2 + (r - w / 2) * math.sin(math.radians(a))
            d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=255)
    a = im.resize((n, n), Image.LANCZOS)
    out = Image.new('RGBA', (n, n), (255, 255, 255, 0))
    out.putalpha(a)
    return out


if __name__ == '__main__':
    pub = os.path.join(ROOT, 'public')
    big = render(512)
    for size, name in [(512, 'icon-512.png'), (192, 'icon-192.png'), (180, 'apple-touch-icon.png'), (32, 'favicon.png')]:
        (big if size == 512 else big.resize((size, size), Image.LANCZOS)).save(os.path.join(pub, name))
    render(512, maskable=True).save(os.path.join(pub, 'icon-maskable-512.png'))
    print('icone scritte in public/')
    android(big)


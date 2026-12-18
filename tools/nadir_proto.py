#!/usr/bin/env python3
"""Prototype #80 : flou ou logo au nadir d'une équirectangulaire 360°, inséré sans recompresser le reste.

Usage : python3 tools/nadir_proto.py demo OUTDIR [--R 25] [--logo logo.png --logo-deg 30 --logo-rot 0]
Dépendances : Pillow, numpy, exiftool, jpegtran/djpeg (libjpeg-turbo-progs). Prototype : n'importe rien de l'appli.
"""
import argparse, hashlib, io, json, math, os, struct, subprocess, sys, time
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, JpegImagePlugin

MCU = 16  # 4:2:0 -> MCU 16x16


# ---------------------------------------------------------------- image d'essai
def make_sample(path, W=7680, H=3840, seed=1):
    rng = np.random.default_rng(seed)
    k = rng.uniform(0.3, 4.0, (10, 2)); ph = rng.uniform(0, 6.28, 10); amp = 1 / (0.5 + np.hypot(*k.T))
    out = np.empty((H, W, 3), np.uint8)
    phi = (np.arange(W) + .5) / W * 2 * np.pi
    for y0 in range(0, H, 256):
        ys = np.arange(y0, min(H, y0 + 256))
        t = (ys + .5) / H * np.pi  # angle depuis le zénith
        T, P = np.meshgrid(t, phi, indexing="ij")
        th = np.pi - T  # angle depuis le nadir
        # sol : plan à 2 m sous la caméra
        r = 2.0 * np.tan(np.clip(th, 0, 1.53))
        gx, gy = r * np.cos(P), r * np.sin(P)
        n = sum(a * np.sin(gx * f[0] * 3 + gy * f[1] * 3 + p) for a, f, p in zip(amp, k, ph))
        n2 = sum(a * np.sin(gx * f[0] * 40 + gy * f[1] * 40 + p) for a, f, p in zip(amp[:5], k[:5], ph[:5]))
        road = (np.abs(gy) < 3.0)[..., None]
        asphalt = np.stack([70 + 14 * n + 8 * n2] * 3, -1)
        grass = np.stack([70 + 10 * n, 105 + 18 * n + 6 * n2, 50 + 8 * n], -1)
        ground = np.where(road, asphalt, grass)
        line = (np.abs(gy) < .08) & (np.sin(gx * 2.5) > .3)
        ground[line] = (225, 225, 215)
        # ciel : dégradé + nuages
        lat = np.pi / 2 - T
        sky = np.stack([95 + 120 * (1 - lat / 1.57), 150 + 80 * (1 - lat / 1.57), 215 + 30 * (1 - lat / 1.57)], -1)
        cl = np.clip(sum(a * np.sin(P * f[0] * 2 + lat * f[1] * 4 + p) for a, f, p in zip(amp, k, ph)) * 1.5, 0, 1)
        sky = sky + cl[..., None] * (255 - sky) * .6
        img = np.where((T > np.pi / 2)[..., None], ground, sky)
        # caméra + perche + ombre au nadir
        deg = np.degrees(th)
        shadow = np.clip(1 - (np.hypot(deg * np.cos(P - 4.7) - 6, deg * np.sin(P - 4.7)) / 16), 0, 1)
        img *= (1 - .5 * shadow)[..., None]
        body = np.clip((9 - deg) / 1.2, 0, 1) + np.clip((2.2 - np.abs(deg * np.sin(P - 1.57))) / .6, 0, 1) * (deg < 24) * (np.cos(P - 1.57) > 0)
        body = np.clip(body, 0, 1)[..., None]
        img = img * (1 - body) + np.array([28, 28, 31]) * body
        img += rng.normal(0, 3.0, img.shape)
        out[ys] = np.clip(img, 0, 255).astype(np.uint8)
    Image.fromarray(out).save(path, "JPEG", quality=90, subsampling="4:2:0")
    subprocess.run(["exiftool", "-q", "-overwrite_original", "-Make=GoPro", "-Model=GoPro MAX 2",
                    "-GPSLatitude=43.6119", "-GPSLatitudeRef=N", "-GPSLongitude=3.8772", "-GPSLongitudeRef=E",
                    "-GPSAltitude=55", "-GPSImgDirection=90", "-DateTimeOriginal=2026:06:01 10:00:00",
                    "-XMP-GPano:ProjectionType=equirectangular", "-XMP-GPano:UsePanoramaViewer=True",
                    "-XMP-GPano:PosePitchDegrees=12", "-XMP-GPano:PoseRollDegrees=0", "-XMP-GPano:PoseHeadingDegrees=90",
                    f"-XMP-GPano:FullPanoWidthPixels={W}", f"-XMP-GPano:FullPanoHeightPixels={H}",
                    f"-XMP-GPano:CroppedAreaImageWidthPixels={W}", f"-XMP-GPano:CroppedAreaImageHeightPixels={H}",
                    "-XMP-GPano:CroppedAreaLeftPixels=0", "-XMP-GPano:CroppedAreaTopPixels=0", path], check=True)
    # APP6 « GoPro » (GPMF factice) + APP2 MPF minimal, injectés après SOI/APP0
    b = open(path, "rb").read()
    app6 = b"GoPro\0" + hashlib.sha256(b"gpmf").digest() * 30
    mpf = b"MPF\0" + b"II*\0" + struct.pack("<I", 8) + struct.pack("<H", 3) \
        + struct.pack("<HHI4s", 0xB000, 7, 4, b"0100") + struct.pack("<HHII", 0xB001, 4, 1, 1) \
        + struct.pack("<HHII", 0xB002, 7, 16, 8 + 2 + 36 + 4) + struct.pack("<I", 0) + struct.pack("<IIIHH", 0x030000, len(b), 0, 0, 0)
    seg = lambda m, d: b"\xff" + bytes([m]) + struct.pack(">H", len(d) + 2) + d
    pos = 2
    if b[2:4] == b"\xff\xe0":
        pos = 4 + struct.unpack(">H", b[4:6])[0]
    open(path, "wb").write(b[:pos] + seg(0xE6, app6) + seg(0xE2, mpf) + b[pos:])


# ---------------------------------------------------------------- géométrie
def bilinear(img, sx, sy, wrapx=False):
    h, w = img.shape[:2]
    x0 = np.floor(sx).astype(np.int64); y0 = np.floor(sy).astype(np.int64)
    fx = (sx - x0)[..., None].astype(np.float32); fy = (sy - y0)[..., None].astype(np.float32)
    def g(xi, yi):
        xi = xi % w if wrapx else np.clip(xi, 0, w - 1)
        return img[np.clip(yi, 0, h - 1), xi]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


class Geo:
    """Bande du bas (Hb lignes à partir de Y0) <-> vue azimutale équidistante centrée sous la caméra."""
    def __init__(self, W, H, band_deg):
        self.W, self.H = W, H
        self.Hb = int(math.ceil(band_deg / 180 * H / MCU) * MCU)
        self.Y0 = H - self.Hb
        self.deg_b = self.Hb / H * 180
        self.s = H / 180.0  # px par degré dans la vue azimutale (= échelle verticale de l'équirect)
        self.N = 2 * int(math.ceil(self.deg_b * self.s)) + 4
        self.c = (self.N - 1) / 2

    def band_theta_phi(self):
        y = np.arange(self.Y0, self.H)[:, None] + .5
        th = (self.H - y) / self.H * 180
        ph = (np.arange(self.W)[None, :] + .5) / self.W * 360
        return np.broadcast_to(th, (self.Hb, self.W)), np.broadcast_to(ph, (self.Hb, self.W))

    def az_theta_phi(self):
        v, u = np.mgrid[0:self.N, 0:self.N].astype(np.float32)
        du, dv = u - self.c, v - self.c
        th = np.hypot(du, dv) / self.s
        ph = (np.degrees(np.arctan2(du, -dv)) % 360)  # haut = devant (x=0), droite = azimut croissant
        return th, ph

    def band_to_az(self, band):
        th, ph = self.az_theta_phi()
        sx = ph / 360 * self.W - .5
        sy = (self.H - th / 180 * self.H) - .5 - self.Y0
        return bilinear(band, sx, sy, wrapx=True)

    def az_to_band(self, layer):
        th, ph = self.band_theta_phi()
        r = th * self.s; a = np.radians(ph)
        return bilinear(layer, (self.c + r * np.sin(a)).astype(np.float32), (self.c - r * np.cos(a)).astype(np.float32))


def smoothstep(x):
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)


def circ_gauss(a, sigma):
    n = a.shape[0]; k = np.fft.rfftfreq(n)
    return np.fft.irfft(np.fft.rfft(a, axis=0) * np.exp(-2 * (np.pi * sigma * k) ** 2)[:, None], n, axis=0)


# ---------------------------------------------------------------- couches (RGB prémultiplié + alpha)
def blur_layer(geo, band, R, feather=4.0, ring=4.0, sigma_deg=1.5, strength=0.18):
    """Floutage façon Street View : couleur moyenne d'un anneau [R, R+ring] par azimut, étirée vers le centre."""
    th, ph = geo.band_theta_phi()
    rows = (th[:, 0] >= R) & (th[:, 0] <= R + ring)
    c = band[rows].mean(0)  # (W,3) couleur par azimut
    c = circ_gauss(c, sigma_deg / 360 * geo.W)
    m = c.mean(0)
    tha, pha = geo.az_theta_phi()
    f = pha / 360 * geo.W - .5; i0 = np.floor(f).astype(int); fr = (f - i0)[..., None]
    ca = c[i0 % geo.W] * (1 - fr) + c[(i0 + 1) % geo.W] * fr
    t = np.clip(tha / R, 0, 1)[..., None]
    fill = m + (ca - m) * t ** 1.3
    fill = np.asarray(Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(strength * R * geo.s)), np.float32)
    w = 1 - smoothstep((tha - R) / feather)
    return np.dstack([fill * w[..., None], w]).astype(np.float32)


def logo_layer(geo, logo_png, size_deg, rot):
    L = Image.open(logo_png).convert("RGBA")
    px = int(size_deg * geo.s)
    L = L.resize((px, int(px * L.height / L.width)), Image.LANCZOS).rotate(rot, Image.BICUBIC, expand=True)
    canvas = Image.new("RGBA", (geo.N, geo.N), (0, 0, 0, 0))
    canvas.alpha_composite(L, (int(geo.c - L.width / 2), int(geo.c - L.height / 2)))
    a = np.asarray(canvas, np.float32) / 255
    return np.dstack([a[..., :3] * 255 * a[..., 3:], a[..., 3:]]).astype(np.float32)


def over(top, bottom):
    return top + bottom * (1 - top[..., 3:])


def default_logo(path):
    im = Image.new("RGBA", (400, 400), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse((4, 4, 396, 396), fill=(20, 60, 140, 235), outline=(255, 255, 255, 255), width=10)
    d.polygon([(200, 40), (250, 190), (150, 190)], fill=(255, 200, 40, 255))  # flèche « devant »
    d.text((200, 270), "GeoSillage", fill=(255, 255, 255, 255), anchor="mm", font=ImageFont.load_default(size=52))
    im.save(path)


# ---------------------------------------------------------------- JPEG sans recompression
def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, **kw)


def read_band(src, geo):
    """Découpe sans perte (jpegtran -crop) puis décode seulement la bande."""
    raw = run(["jpegtran", "-copy", "none", "-crop", f"{geo.W}x{geo.Hb}+0+{geo.Y0}", src]).stdout
    return np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"), np.float32), raw


def insert_band(src, geo, band_u8, dst):
    with Image.open(src) as im:
        qt = im.quantization; sub = JpegImagePlugin.get_sampling(im)
    buf = io.BytesIO()
    Image.fromarray(band_u8).save(buf, "JPEG", qtables=qt, subsampling=sub)  # mêmes tables, même sous-échantillonnage
    bp = dst + ".band.jpg"; open(bp, "wb").write(buf.getvalue())
    out = run(["jpegtran", "-copy", "all", "-drop", f"+0+{geo.Y0}", bp, src]).stdout
    open(dst, "wb").write(out); os.remove(bp)


def process(src, dst, mode, R=25.0, feather=4.0, logo=None, logo_deg=30.0, logo_rot=0.0):
    t = {}; t0 = time.time()
    W, H = Image.open(src).size
    ext = max(R + feather + 2, (logo_deg / 2) * 1.5 + 2 if mode in ("logo", "both") else 0)
    geo = Geo(W, H, ext)
    band, _ = read_band(src, geo); t["crop+decode"] = time.time() - t0; t1 = time.time()
    layer = np.zeros((geo.N, geo.N, 4), np.float32)
    if mode in ("blur", "both"):
        layer = over(blur_layer(geo, band, R, feather), layer)
    if mode in ("logo", "both"):
        layer = over(logo_layer(geo, logo, logo_deg, logo_rot), layer)
    lb = geo.az_to_band(layer)
    new = lb[..., :3] + band * (1 - lb[..., 3:])
    t["compose"] = time.time() - t1; t1 = time.time()
    insert_band(src, geo, np.clip(new + .5, 0, 255).astype(np.uint8), dst)
    t["encode+jpegtran"] = time.time() - t1; t["total"] = time.time() - t0
    return geo, t


# ---------------------------------------------------------------- vérifications
def segments(path):
    b = open(path, "rb").read(); i = 2; out = []
    while i < len(b) and b[i] == 0xFF:
        m = b[i + 1]
        if m == 0xDA: break
        n = struct.unpack(">H", b[i + 2:i + 4])[0]
        out.append((f"FF{m:02X}", n, hashlib.sha1(b[i + 4:i + 2 + n]).hexdigest()[:10])); i += 2 + n
    return out


def exif_dump(path):
    t = run(["exiftool", "-a", "-G1", "-s", path]).stdout.decode()
    return {l for l in t.splitlines() if not l.startswith(("[File]", "[System]", "[ExifTool]"))}


def djpeg(path):
    raw = run(["djpeg", "-nosmooth", "-ppm", path]).stdout  # sans lissage chroma : comparaison exacte
    return np.asarray(Image.open(io.BytesIO(raw)))


def verify(src, dst, geo):
    r = {}
    a, b = djpeg(src), djpeg(dst)
    top = geo.Y0
    r["pixels_hors_bande_identiques"] = bool(np.array_equal(a[:top], b[:top]))
    r["lignes_hors_bande"] = top
    r["bande_modifiee_px_max"] = int(np.abs(a[top:].astype(int) - b[top:]).max())
    ca = run(["jpegtran", "-copy", "none", "-crop", f"{geo.W}x{top}+0+0", src]).stdout
    cb = run(["jpegtran", "-copy", "none", "-crop", f"{geo.W}x{top}+0+0", dst]).stdout
    r["coef_DCT_hors_bande_identiques(crop sans perte, octets)"] = ca == cb
    sa, sb = segments(src), segments(dst)
    r["segments_APP_identiques"] = [s for s in sa if s[0] != "FFDB"] == [s for s in sb if s[0] != "FFDB"]
    r["segments"] = [s[0] for s in sb if s[0].startswith("FFE")]
    ea, eb = exif_dump(src), exif_dump(dst)
    r["exiftool_diff"] = sorted(ea ^ eb)[:6]
    r["taille_octets"] = (os.path.getsize(src), os.path.getsize(dst))
    return r


# ---------------------------------------------------------------- rendus
def az_view(path, geo, size=800):
    band, _ = read_band(path, geo)
    a = geo.band_to_az(band)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    ctr = int(geo.c); rad = int(geo.deg_b * geo.s)
    return im.crop((ctr - rad, ctr - rad, ctr + rad, ctr + rad)).resize((size, size), Image.LANCZOS)


def demo(a):
    os.makedirs(a.outdir, exist_ok=True); od = a.outdir
    src = os.path.join(od, "sample.jpg")
    if not os.path.exists(src):
        t = time.time(); make_sample(src); print(f"échantillon créé en {time.time()-t:.0f} s ({os.path.getsize(src)/1e6:.1f} Mo)")
    logo = a.logo or os.path.join(od, "logo.png")
    if not a.logo: default_logo(logo)
    res = {}; outs = {}
    for mode in ("blur", "logo"):
        dst = os.path.join(od, f"out_{mode}.jpg"); outs[mode] = dst
        geo, t = process(src, dst, mode, a.R, a.feather, logo, a.logo_deg, a.logo_rot)
        res[mode] = {"temps_s": {k: round(v, 2) for k, v in t.items()}, "bande": f"{geo.W}x{geo.Hb} @ y={geo.Y0}", **verify(src, dst, geo)}
    print(json.dumps(res, indent=1, ensure_ascii=False, default=str))
    g = Geo(*Image.open(src).size, a.R + a.feather + 2)
    rd = a.render_dir; os.makedirs(rd, exist_ok=True)
    gl = Geo(g.W, g.H, max(g.deg_b, a.logo_deg * .75 + 2))
    views = {"avant": az_view(src, gl), "flou": az_view(outs["blur"], gl), "logo": az_view(outs["logo"], gl)}
    for k, v in views.items(): v.save(os.path.join(rd, f"nadir_{k}.jpg"), quality=85)
    strips = [Image.fromarray(read_band(p, g)[0].astype(np.uint8)).resize((1600, int(g.Hb * 1600 / g.W))) for p in (src, outs["blur"], outs["logo"])]
    sheet = Image.new("RGB", (1600, sum(s.height for s in strips) + 8), "white"); y = 0
    for s in strips: sheet.paste(s, (0, y)); y += s.height + 4
    sheet.save(os.path.join(rd, "bande_equirect.jpg"), quality=85)


if __name__ == "__main__":
    p = argparse.ArgumentParser(); sp = p.add_subparsers(dest="cmd", required=True)
    d = sp.add_parser("demo"); d.add_argument("outdir"); d.add_argument("--render-dir", default="tools/nadir_proto_out")
    d.add_argument("--R", type=float, default=25); d.add_argument("--feather", type=float, default=4)
    d.add_argument("--logo"); d.add_argument("--logo-deg", type=float, default=30); d.add_argument("--logo-rot", type=float, default=0)
    a = p.parse_args(); demo(a)

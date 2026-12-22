"""Blur or logo at the nadir of 360° equirectangular photos (#80), inserted without recompressing the rest.

The nadir is the bottom pole of the image (straight under the camera, where the pole or helmet is), not the true
nadir corrected for pitch. Only a bottom band, aligned on JPEG MCU rows, is decoded, edited and re-encoded with the
source's quantization tables and subsampling; `jpegtran -drop` puts it back: every MCU above the band keeps its DCT
coefficients. jpegtran only gives the image data (`-copy none`): the header is rebuilt from the source, every APPn
/COM segment (EXIF, XMP, GPMF, MPF) copied byte for byte and in order, whatever jpegtran does with markers. GoPro files are MPO (a preview JPEG
after the main one, APP2 MPF index): jpegtran drops what follows the first EOI, so the original trailing bytes are put
back and the MPF index is fixed (size of image 1, offsets of the others). Nothing here writes outside a temporary
folder: `render` returns the new file's bytes.
"""

import functools
import hashlib
import io
import json
import math
import os
import re
import secrets
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, JpegImagePlugin

from . import config

MODES = ("none", "blur", "logo")
DEFAULTS = {"nadir_mode": "none", "nadir_size": 25.0, "nadir_shape": "disc",
            "nadir_logo_rotation": 0}  # size: radius of the covered disc (degrees); rotation: logo, clockwise from above
SHAPES = ("disc", "mask")
MASK_VIEW = 84.0  # a drawn mask is a square PNG of the azimuthal view covering +-84 degrees from the nadir...
MASK_PX = 672  # ... at 4 px per degree
MASK_PX_72 = 576  # former frame (+-72 degrees, same scale): centred in the new one, pixel for pixel
MASK_LIMIT = 75.0  # ... where only the first 75 degrees may be covered
SIZE_MIN, SIZE_MAX = 5.0, 75.0
FEATHER = 4.0  # degrees of soft edge outside the disc
LOGO_MAX_BYTES = 10_000_000
LOGO_MAX_PX = 2048


class NadirError(Exception):
    """Message in French (translated by i18n.tr at the API)."""


@functools.lru_cache(maxsize=1)
def jpegtran() -> str | None:
    return os.environ.get("PSS_JPEGTRAN") or shutil.which("jpegtran")


def available() -> bool:
    return jpegtran() is not None


# ------------------------------------------------------------------ logos, drawn masks and profiles (DATA_DIR only)
# A project refers to its logo and mask by content (settings nadir_logo / nadir_mask = sha256 of an immutable file of
# nadir_assets, "" = none), so that undo restores them. Key absent (project older than the profiles): the former global
# logo and per-project mask, never written again.
DEFAULT_PROFILE = "default"
DEFAULT_PROFILE_NAME = "Par défaut"
ASSET_KEYS = {"logo": "nadir_logo", "mask": "nadir_mask"}


def put_asset(data: bytes) -> str:
    h = hashlib.sha256(data).hexdigest()
    p = config.DATA_DIR / "nadir_assets" / f"{h}.png"
    if not p.is_file():
        _write(p, data)
    return h


def _write(p: Path, data: bytes) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f"{p.name}.{secrets.token_hex(4)}.tmp")  # unique: concurrent requests write the same files
    tmp.write_bytes(data)
    tmp.replace(p)


def mask_path(pid: str) -> Path:
    """Former per-project mask (projects older than the profiles)."""
    from . import db

    db.project_dir(pid)  # validates the id: never an arbitrary path
    return config.DATA_DIR / "nadir_masks" / f"{pid}.png"


def asset(settings: dict, kind: str, pid: str | None) -> Path | None:
    """Logo or mask file of a project, or None."""
    h = settings.get(ASSET_KEYS[kind])
    if h is None:
        p = config.DATA_DIR / "nadir_logo.png" if kind == "logo" else (mask_path(pid) if pid else None)
    elif re.fullmatch(r"[0-9a-f]{64}", h):
        p = config.DATA_DIR / "nadir_assets" / f"{h}.png"
    else:
        return None
    return p if p is not None and p.is_file() else None


def png_logo(data: bytes) -> bytes:
    """Validate a PNG logo and re-encode it (RGBA, at most LOGO_MAX_PX)."""
    if len(data) > LOGO_MAX_BYTES:
        raise NadirError("Logo trop lourd (10 Mo au plus)")
    try:
        im = Image.open(io.BytesIO(data))
        if im.format != "PNG":
            raise NadirError("Le logo doit être une image PNG")
        im = im.convert("RGBA")
    except NadirError:
        raise
    except Exception:
        raise NadirError("Le logo doit être une image PNG") from None
    im.thumbnail((LOGO_MAX_PX, LOGO_MAX_PX))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def _to_frame(a: Image.Image) -> Image.Image:
    """A mask in the 672 px frame: a former 576 px one is only padded, any other size is scaled to it."""
    if a.size == (MASK_PX_72, MASK_PX_72):
        out = Image.new("L", (MASK_PX, MASK_PX), 0)
        out.paste(a, ((MASK_PX - MASK_PX_72) // 2,) * 2)
        return out
    return a if a.size == (MASK_PX, MASK_PX) else a.resize((MASK_PX, MASK_PX), Image.BILINEAR)


def png_mask(data: bytes) -> bytes:
    """Validate a drawn mask (PNG, alpha channel or luminance = covered zone) and re-encode it as 672 x 672 'L'."""
    if len(data) > LOGO_MAX_BYTES:
        raise NadirError("Image trop lourde (10 Mo au plus)")
    try:
        im = Image.open(io.BytesIO(data))
        if im.format != "PNG":
            raise NadirError("Le masque doit être une image PNG")
        alpha = "A" in im.getbands() or "transparency" in im.info
        im = im.convert("RGBA")
        a = im.getchannel("A") if alpha else im.convert("L")
    except NadirError:
        raise
    except Exception:
        raise NadirError("Le masque doit être une image PNG") from None
    a = _to_frame(a).point(lambda v: 255 if v > 127 else 0)
    if not np.asarray(a).any():
        raise NadirError("Zone vide : dessinez la zone à flouter")
    if mask_theta_max(np.asarray(a) > 0) > MASK_LIMIT + 0.5:
        raise NadirError("La zone dépasse 75° depuis le nadir")
    buf = io.BytesIO()
    a.save(buf, "PNG")
    return buf.getvalue()


def save_mask(data: bytes, dest: Path) -> None:
    _write(dest, png_mask(data))


def _profiles_dir() -> Path:
    return config.DATA_DIR / "nadir_profiles"


def _profile_dir(prid: str) -> Path:
    if prid != DEFAULT_PROFILE and not re.fullmatch(r"[0-9a-f]{12}", prid):
        raise NadirError("Profil introuvable")
    return _profiles_dir() / prid


def _ensure_default() -> None:
    """First use: the former global defaults, logo and mask become the profile « Par défaut » (copies: nothing lost)."""
    d = _profiles_dir() / DEFAULT_PROFILE
    if (d / "profile.json").is_file():
        return
    try:
        old = json.loads((config.DATA_DIR / "defaults.json").read_text())
    except (OSError, ValueError):
        old = {}
    for src, name in (("nadir_logo.png", "logo.png"), ("nadir_mask.png", "mask.png")):
        if (config.DATA_DIR / src).is_file():
            _write(d / name, (config.DATA_DIR / src).read_bytes())
    values = {k: old.get(k, v) for k, v in DEFAULTS.items()}
    _write(d / "profile.json", json.dumps({"name": DEFAULT_PROFILE_NAME, **values}).encode())


def get_profile(prid: str) -> dict:
    _ensure_default()
    d = _profile_dir(prid)
    try:
        p = json.loads((d / "profile.json").read_text())
    except (OSError, ValueError):
        raise NadirError("Profil introuvable") from None
    return {"id": prid, "name": p["name"], **{k: p.get(k, v) for k, v in DEFAULTS.items()},
            "logo": (d / "logo.png").is_file()}


def list_profiles() -> list[dict]:
    _ensure_default()
    ids = [d.name for d in _profiles_dir().iterdir() if (d / "profile.json").is_file()]
    out = [get_profile(i) for i in ids]
    return sorted(out, key=lambda p: (p["id"] != DEFAULT_PROFILE, p["name"].casefold()))


def _check_name(name: str, prid: str | None) -> str:
    name = name.strip()
    if not 1 <= len(name) <= 60:
        raise NadirError("Nom de profil : 1 à 60 caractères")
    if any(p["name"].casefold() == name.casefold() and p["id"] != prid for p in list_profiles()):
        raise NadirError("Un profil porte déjà ce nom")
    return name


def save_profile(prid: str | None, name: str | None, values: dict, logo: Path | None, mask: Path | None) -> dict:
    """New profile (`prid` None) or overwrite of an existing one with the values, logo and mask of a project."""
    if prid is None:
        name, prid = _check_name(name or "", None), secrets.token_hex(6)
    else:
        name = get_profile(prid)["name"]
    d = _profile_dir(prid)
    for src, file in ((logo, "logo.png"), (mask, "mask.png")):
        if src is not None:
            _write(d / file, src.read_bytes())
        else:
            (d / file).unlink(missing_ok=True)
    _write(d / "profile.json", json.dumps({"name": name, **{k: values.get(k, v) for k, v in DEFAULTS.items()}}).encode())
    return get_profile(prid)


def rename_profile(prid: str, name: str) -> dict:
    if prid == DEFAULT_PROFILE:
        raise NadirError("Le profil « Par défaut » ne peut être ni renommé ni supprimé")
    p = get_profile(prid)
    p["name"] = _check_name(name, prid)
    _write(_profile_dir(prid) / "profile.json", json.dumps({"name": p["name"], **{k: p[k] for k in DEFAULTS}}).encode())
    return get_profile(prid)


def delete_profile(prid: str) -> None:
    if prid == DEFAULT_PROFILE:
        raise NadirError("Le profil « Par défaut » ne peut être ni renommé ni supprimé")
    get_profile(prid)
    shutil.rmtree(_profile_dir(prid))


def profile_settings(prid: str) -> dict:
    """Project settings copied from a profile: values + its logo and mask (as assets)."""
    p = get_profile(prid)
    out = {k: p[k] for k in DEFAULTS}
    for kind, key in ASSET_KEYS.items():
        f = _profile_dir(prid) / f"{kind}.png"
        out[key] = put_asset(f.read_bytes()) if f.is_file() else ""
    return out


# ------------------------------------------------------------------ mask geometry
def mask_theta_max(m: np.ndarray) -> float:
    """Angle from the nadir (degrees) of the farthest covered pixel of a boolean mask: the top of the zone."""
    ys, xs = np.nonzero(m)
    if not len(ys):
        return 0.0
    c = (MASK_PX - 1) / 2
    return float((np.hypot(xs - c, ys - c).max() + 0.5) / (MASK_PX / (2 * MASK_VIEW)))


def load_mask(path: Path | None) -> np.ndarray | None:
    """Float mask (672 x 672, 0..1) or None when missing or empty (nothing to cover)."""
    if path is None or not Path(path).is_file():
        return None
    im = Image.open(path).convert("L")
    if im.size not in ((MASK_PX, MASK_PX), (MASK_PX_72, MASK_PX_72)):
        return None
    m = np.asarray(_to_frame(im), np.float32) / 255
    if not (m > 0.5).any():
        return None
    return m


# ------------------------------------------------------------------ geometry
def _bilinear(img, sx, sy, wrapx=False):
    h, w = img.shape[:2]
    x0 = np.floor(sx).astype(np.int64)
    y0 = np.floor(sy).astype(np.int64)
    fx = (sx - x0)[..., None].astype(np.float32)
    fy = (sy - y0)[..., None].astype(np.float32)

    def g(xi, yi):
        xi = xi % w if wrapx else np.clip(xi, 0, w - 1)
        return img[np.clip(yi, 0, h - 1), xi]

    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


class Geo:
    """Bottom band (Hb rows from Y0) <-> azimuthal equidistant view centred on the bottom pole (N x N)."""

    def __init__(self, W: int, H: int, band_deg: float, align: int = 1):
        self.W, self.H = W, H
        self.Hb = min(H, int(math.ceil(band_deg / 180 * H / align) * align))
        self.Y0 = H - self.Hb
        self.deg_b = self.Hb / H * 180
        self.s = H / 180.0  # pixels per degree (vertical scale of the equirectangular image)
        self.N = 2 * int(math.ceil(self.deg_b * self.s)) + 4
        self.c = (self.N - 1) / 2

    def band_theta_phi(self):
        y = np.arange(self.Y0, self.H, dtype=np.float32)[:, None] + 0.5
        th = (self.H - y) / self.H * 180
        ph = (np.arange(self.W, dtype=np.float32)[None, :] + 0.5) / self.W * 360
        return np.broadcast_to(th, (self.Hb, self.W)), np.broadcast_to(ph, (self.Hb, self.W))

    def az_theta_phi(self):
        v, u = np.mgrid[0 : self.N, 0 : self.N].astype(np.float32)
        du, dv = u - self.c, v - self.c
        return np.hypot(du, dv) / self.s, np.degrees(np.arctan2(du, -dv)) % 360

    def band_to_az(self, band):
        th, ph = self.az_theta_phi()
        return _bilinear(band, ph / 360 * self.W - 0.5, (self.H - th / 180 * self.H) - 0.5 - self.Y0, wrapx=True)

    def az_to_band(self, layer):
        idx, w = _band_map(self.W, self.H, self.Hb, self.N)
        flat = layer.reshape(-1, layer.shape[-1])
        out = flat[idx[0]] * w[0]
        for k in range(1, 4):
            out += flat[idx[k]] * w[k]
        return out.reshape(self.Hb, self.W, -1)


@functools.lru_cache(maxsize=4)
def _band_map(W: int, H: int, Hb: int, N: int):
    """Bilinear sampling of the azimuthal view for every band pixel: same for all photos of an export (cached)."""
    c = (N - 1) / 2
    r = (Hb - np.arange(Hb, dtype=np.float32)[:, None] - 0.5)  # rows from the bottom = degrees * pixels per degree
    a = np.radians((np.arange(W, dtype=np.float32)[None, :] + 0.5) / W * 360)
    sx, sy = (c + r * np.sin(a)).ravel(), (c - r * np.cos(a)).ravel()
    x0, y0 = np.floor(sx).astype(np.int32), np.floor(sy).astype(np.int32)  # int32: half the cached memory
    fx, fy = (sx - x0).astype(np.float32)[:, None], (sy - y0).astype(np.float32)[:, None]
    i = lambda x, y: np.clip(y, 0, N - 1) * N + np.clip(x, 0, N - 1)
    idx = (i(x0, y0), i(x0 + 1, y0), i(x0, y0 + 1), i(x0 + 1, y0 + 1))
    w = ((1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy)
    return idx, w


def _smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def _circ_gauss(a, sigma):
    n = a.shape[0]
    k = np.fft.rfftfreq(n)
    return np.fft.irfft(np.fft.rfft(a, axis=0) * np.exp(-2 * (np.pi * sigma * k) ** 2)[:, None], n, axis=0)


# ------------------------------------------------------------------ layers (premultiplied RGB + alpha, N x N)
def _blur_layer(geo: Geo, band, R: float, ring=4.0, sigma_deg=1.5, strength=0.18):
    """Nadir blur: mean colour of a ring [R, R+ring] per azimuth, stretched towards the centre."""
    th, _ = geo.band_theta_phi()
    rows = (th[:, 0] >= R) & (th[:, 0] <= R + ring)
    c = band[rows].mean(0) if rows.any() else band[:1].mean(0)
    c = _circ_gauss(c, sigma_deg / 360 * geo.W).astype(np.float32)
    m = c.mean(0)
    tha, pha = geo.az_theta_phi()
    f = pha / 360 * geo.W - 0.5
    i0 = np.floor(f).astype(np.int64)
    fr = (f - i0)[..., None]
    ca = c[i0 % geo.W] * (1 - fr) + c[(i0 + 1) % geo.W] * fr
    t = np.clip(tha / R, 0, 1)[..., None]
    fill = m + (ca - m) * t**1.3
    fill = np.asarray(Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(strength * R * geo.s)), np.float32)
    w = 1 - _smoothstep((tha - R) / FEATHER)
    return np.dstack([fill * w[..., None], w]).astype(np.float32)


def _fill_known(img, known):
    """Push-pull diffusion: unknown pixels take the colours of the known ones around them (smooth, nearest first)."""
    w = known.astype(np.float32)
    c = img * w[..., None]
    if min(w.shape) <= 8 or w.all():
        tot = max(float(w.sum()), 1.0)
        return np.broadcast_to(c.reshape(-1, c.shape[-1]).sum(0) / tot, img.shape).copy()
    h2, w2 = w.shape[0] // 2 * 2, w.shape[1] // 2 * 2
    cs = c[:h2, :w2].reshape(h2 // 2, 2, w2 // 2, 2, -1).sum((1, 3))
    ws = w[:h2, :w2].reshape(h2 // 2, 2, w2 // 2, 2).sum((1, 3))
    low = cs / np.maximum(ws, 1e-6)[..., None]
    low = _fill_known(low.astype(np.float32), ws > 0)
    up = np.repeat(np.repeat(low, 2, 0), 2, 1)
    up = np.pad(up, ((0, w.shape[0] - up.shape[0]), (0, w.shape[1] - up.shape[1]), (0, 0)), mode="edge")
    return np.where(known[..., None], img, up)


def _mask_on_view(geo: Geo, mask: np.ndarray) -> np.ndarray:
    """The drawn mask (+-84 deg, 4 px/deg) resampled on the azimuthal view of `geo`."""
    v, u = np.mgrid[0 : geo.N, 0 : geo.N].astype(np.float32)
    k = MASK_PX / (2 * MASK_VIEW)
    mc = (MASK_PX - 1) / 2
    sx, sy = mc + (u - geo.c) / geo.s * k, mc + (v - geo.c) / geo.s * k
    return _bilinear(mask[..., None], sx, sy)[..., 0]


def _mask_blur_layer(geo: Geo, band, mask: np.ndarray, strength=0.18):
    """Blur of a drawn zone: filled from the colours around it, strongly blurred, edge faded over FEATHER degrees."""
    m = _mask_on_view(geo, mask)
    inside = m > 0.5
    tha, _ = geo.az_theta_phi()
    az = geo.band_to_az(band)
    # holes (erased parts of the zone) are not sources of colour: only the picture around the whole zone is
    out = Image.fromarray(np.where(inside, 255, 0).astype(np.uint8)).copy()  # copy: writable
    ImageDraw.floodfill(out, (0, 0), 128)  # the corner of the view is never covered
    outside = np.asarray(out) == 128
    known = outside & (tha <= geo.deg_b - 0.5)
    fill = _fill_known(az, known)
    r_eq = math.sqrt(inside.sum() / math.pi) / geo.s  # equivalent radius in degrees
    fill = np.asarray(Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(max(1.0, strength * r_eq * geo.s))), np.float32)
    g = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(FEATHER / 2.5 * geo.s)), np.float32) / 255
    # soft edge on both sides of the border: a hole shows the picture again, a thin one only partly
    w = np.where(inside, 1.0, _smoothstep(np.minimum(g, 1 - g) / 0.5))
    return np.dstack([fill * w[..., None], w]).astype(np.float32)


def _logo_layer(geo: Geo, logo: Path, R: float, rotation: float = 0):
    """The logo, its longer side spanning the diameter of the disc, centred on the nadir, turned `rotation` degrees
    clockwise as seen from above."""
    L = Image.open(logo).convert("RGBA")
    px = max(1, int(2 * R * geo.s))
    k = px / max(L.width, L.height)
    L = L.resize((max(1, round(L.width * k)), max(1, round(L.height * k))), Image.LANCZOS)
    if rotation % 360:  # premultiplied: no dark fringe at the transparent edges
        L = L.convert("RGBa").rotate(-rotation, Image.BICUBIC, expand=True).convert("RGBA")
    canvas = Image.new("RGBA", (geo.N, geo.N), (0, 0, 0, 0))
    x, y = int(geo.c - L.width / 2), int(geo.c - L.height / 2)  # negative: a large logo wider than the preview view
    canvas.alpha_composite(L, (max(x, 0), max(y, 0)), (max(-x, 0), max(-y, 0)))
    a = np.asarray(canvas, np.float32) / 255
    return np.dstack([a[..., :3] * 255 * a[..., 3:], a[..., 3:]]).astype(np.float32)


def _band_deg(mode: str, R: float) -> float:
    return (R * math.sqrt(2) if mode == "logo" else R + FEATHER) + 2


def _layer(geo: Geo, band, mode: str, R: float, logo: Path | None, mask: np.ndarray | None = None, rotation: float = 0):
    if mode == "blur" and mask is not None:
        return _mask_blur_layer(geo, band, mask)
    if mode == "blur":
        return _blur_layer(geo, band, R)
    if logo is None or not Path(logo).is_file():
        raise NadirError("Aucun logo : choisissez une image PNG dans les réglages")
    return _logo_layer(geo, logo, R, rotation)


def _check(mode: str, size: float) -> None:
    if mode not in ("blur", "logo"):
        raise NadirError("Mode de nadir inconnu")
    if not SIZE_MIN <= size <= SIZE_MAX:
        raise NadirError("Taille du nadir hors limites")


# ------------------------------------------------------------------ JPEG without recompression
def app_segments(b: bytes) -> list[bytes]:
    """APPn segments (EXIF, XMP, GPMF, MPF...) before the image data, in order."""
    i, out = 2, []
    while i + 4 <= len(b) and b[i] == 0xFF and b[i + 1] != 0xDA:
        n = struct.unpack(">H", b[i + 2 : i + 4])[0]
        if 0xE0 <= b[i + 1] <= 0xEF:
            out.append(b[i : i + 2 + n])
        i += 2 + n
    return out


def _mpf(b: bytes):
    """MP index of a JPEG/MPO: (segment start, MP header position, endian, entries position, count) or None."""
    i = 2
    while i + 4 <= len(b) and b[i] == 0xFF and b[i + 1] != 0xDA:
        n = struct.unpack(">H", b[i + 2 : i + 4])[0]
        if b[i + 1] == 0xE2 and b[i + 4 : i + 8] == b"MPF\0":
            h = i + 8
            e = {b"II*\0": "<", b"MM\0*": ">"}.get(b[h : h + 4])
            if e is None:
                raise NadirError("Index MPF illisible : nadir non appliqué")
            ifd = h + struct.unpack(e + "I", b[h + 4 : h + 8])[0]
            for k in range(struct.unpack(e + "H", b[ifd : ifd + 2])[0]):
                tag, _, cnt, val = struct.unpack(e + "HHII", b[ifd + 2 + 12 * k : ifd + 14 + 12 * k])
                if tag == 0xB002:
                    if not cnt or cnt % 16 or h + val + cnt > i + 2 + n:
                        raise NadirError("Index MPF illisible : nadir non appliqué")
                    return i, h, e, h + val, cnt // 16
            raise NadirError("Index MPF illisible : nadir non appliqué")
        i += 2 + n
    return None


def _mpf_entries(b: bytes, mp) -> list[list[int]]:
    _, _, e, pos, cnt = mp
    return [list(struct.unpack(e + "III", b[pos + 16 * k : pos + 16 * k + 12])) for k in range(cnt)]


def _jpeg_end(b: bytes) -> int | None:
    """End of the first JPEG in `b` (just after its EOI), by walking the markers; None if malformed."""
    if b[:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 2 <= len(b):
        if b[i] != 0xFF:
            return None
        m = b[i + 1]
        if m == 0xFF:  # fill byte
            i += 1
            continue
        if m == 0xD9:
            return i + 2
        if 0xD0 <= m <= 0xD7 or m == 0x01:
            i += 2
            continue
        if i + 4 > len(b):
            return None
        i += 2 + struct.unpack(">H", b[i + 2 : i + 4])[0]
        if m == 0xDA:  # entropy-coded data: up to the next marker other than FF00 / RSTn
            while True:
                i = b.find(b"\xff", i)
                if i < 0 or i + 1 >= len(b):
                    return None
                if b[i + 1] == 0 or 0xD0 <= b[i + 1] <= 0xD7 or b[i + 1] == 0xFF:
                    i += 1 if b[i + 1] == 0xFF else 2
                    continue
                break
    return None


MPF_SLACK = 8192  # GoPro MAX declares image 1 ~1.7 kB shorter than it is; more than this = really inconsistent


def _mpf_tail(b: bytes) -> tuple[bytes, int]:
    """Bytes after the first image of an MPO (the other images, unchanged) and the first image's real length.
    The declared length of image 1 is not trusted (wrong on GoPro MAX files): its end is its EOI."""
    mp = _mpf(b)
    if mp is None:
        return b"", len(b)
    ents = _mpf_entries(b, mp)
    end = _jpeg_end(b)
    ok = ents[0][2] == 0 and end is not None and abs(ents[0][1] - end) <= MPF_SLACK
    starts = []
    for _, size, off in ents[1:]:
        a = mp[1] + off
        ok = ok and end is not None and end <= a and a + size <= len(b) and b[a : a + 2] == b"\xff\xd8"
        starts.append(a)
    ok = ok and (not starts or min(starts) - end <= MPF_SLACK)  # at most a little padding before image 2
    if not ok:
        raise NadirError("Index MPF incohérent : nadir non appliqué")
    return b[end:], end


def _mpf_reattach(out: bytes, tail: bytes, size0: int) -> bytes:
    """Rebuilt first image (same header as the source) + the original other images; MPF: new size of image 1,
    offsets of the others shifted by the change of length of image 1."""
    mp = _mpf(out)
    shift = len(out) - size0  # offsets are relative to the MP header, at the same place as in the source
    b = bytearray(out)
    e, pos = mp[2], mp[3]
    for k, (attr, size, off) in enumerate(_mpf_entries(out, mp)):
        if k == 0:
            size = len(out)
        elif off:
            off += shift
        b[pos + 16 * k : pos + 16 * k + 12] = struct.pack(e + "III", attr, size, off)
    return bytes(b) + tail


def _header(b: bytes) -> tuple[list[tuple[int, int, int]], int]:
    """Segments between SOI and SOS: [(marker, start, end)], and the position of SOS."""
    if b[:2] != b"\xff\xd8":
        raise NadirError("JPEG illisible : nadir non appliqué")
    i, segs = 2, []
    while True:
        while i < len(b) and b[i] == 0xFF and i + 1 < len(b) and b[i + 1] == 0xFF:  # fill bytes
            i += 1
        if i + 4 > len(b) or b[i] != 0xFF:
            raise NadirError("JPEG illisible : nadir non appliqué")
        if b[i + 1] == 0xDA:
            return segs, i
        end = i + 2 + struct.unpack(">H", b[i + 2 : i + 4])[0]
        if end > len(b):
            raise NadirError("JPEG illisible : nadir non appliqué")
        segs.append((b[i + 1], i, end))
        i = end


def _is_meta(m: int) -> bool:
    return 0xE0 <= m <= 0xEF or m == 0xFE  # APPn, COM


def _seg_name(m: int) -> str:
    return f"APP{m - 0xE0}" if 0xE0 <= m <= 0xEF else "COM" if m == 0xFE else f"FF{m:02X}"


def _dqt(b: bytes, segs) -> dict[int, tuple[int, ...]]:
    t = {}
    for m, s, e in segs:
        if m != 0xDB:
            continue
        i = s + 4
        while i < e:
            pq, tq = b[i] >> 4, b[i] & 15
            n = 128 if pq else 64
            t[tq] = struct.unpack((">64H" if pq else "64B"), b[i + 1 : i + 1 + n])
            i += 1 + n
    return t


def _sof(b: bytes, segs) -> bytes | None:
    """SOF payload (precision, size, components with sampling and table ids), whatever the SOF type."""
    for m, s, e in segs:
        if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
            return b[s + 4 : e]
    return None


def _rebuild(img: bytes, orig: bytes) -> bytes:
    """SOI + every APPn/COM segment of `orig`, byte for byte and in order + the tables and image data of `img`
    (jpegtran output): what jpegtran does with the markers no longer matters."""
    osegs, _ = _header(orig)
    isegs, isos = _header(img)
    sof = _sof(orig, osegs)
    if sof is None or sof != _sof(img, isegs):
        raise NadirError("jpegtran a changé la structure de l'image (dimensions ou sous-échantillonnage) : nadir non appliqué")
    ids = {sof[6 + 3 * k + 2] for k in range(sof[5])}
    qo, qi = _dqt(orig, osegs), _dqt(img, isegs)
    if any(qo.get(k) is None or qo.get(k) != qi.get(k) for k in ids):
        raise NadirError("jpegtran a changé les tables de quantification : nadir non appliqué")
    end = _jpeg_end(img)
    if end is None:
        raise NadirError("JPEG illisible : nadir non appliqué")
    return b"".join([b"\xff\xd8", *(orig[s:e] for m, s, e in osegs if _is_meta(m)),
                     *(img[s:e] for m, s, e in isegs if not _is_meta(m)), img[isos:end]])


def meta_diff(out: bytes, orig: bytes) -> str | None:
    """First APPn/COM segment of `out` that differs from `orig` (MPF: only its entries may change), described by
    marker, rank, position and sizes (never its contents); None if all are kept."""
    so, _ = _header(orig)
    sn, _ = _header(out)
    a = [(m, s, e) for m, s, e in so if _is_meta(m)]
    b = [(m, s, e) for m, s, e in sn if _is_meta(m)]
    mp = _mpf(orig)
    for k in range(max(len(a), len(b))):
        x, y = (a[k] if k < len(a) else None), (b[k] if k < len(b) else None)
        if x and y and x[0] == y[0]:
            u, v = orig[x[1] : x[2]], out[y[1] : y[2]]
            if mp and x[1] == mp[0] and len(u) == len(v):  # MPF: the entries (sizes, offsets) are rewritten
                p, q = mp[3] - mp[0], mp[3] - mp[0] + 16 * mp[4]
                u, v = u[:p] + u[q:], v[:p] + v[q:]
            if u == v:
                continue
        m = (x or y)[0]
        return (f"{_seg_name(m)} n°{k + 1} @{(x or y)[1]} : "
                f"{_seg_name(x[0]) + ' ' + str(x[2] - x[1]) if x else '-'} → "
                f"{_seg_name(y[0]) + ' ' + str(y[2] - y[1]) if y else '-'} o")
    return None


def _run(cmd: list[str]) -> bytes:
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0:
        raise NadirError("jpegtran a échoué : " + r.stderr.decode(errors="replace").strip()[:200])
    return r.stdout


def mask_band_deg(mask: np.ndarray) -> float:
    """Band height for a drawn zone: its top point (farthest from the nadir) + the fade."""
    return mask_theta_max(mask > 0.5) + FEATHER + 2


def render(src: Path, mode: str, size: float, logo: Path | None = None, mask_file: Path | None = None,
           rotation: float = 0) -> bytes:
    """New JPEG bytes of `src` with the nadir covered; only the bottom MCU rows differ.
    `mask_file`: a drawn zone (blur only) in place of the disc; missing or empty = the picture unchanged."""
    _check(mode, size)
    mask = load_mask(mask_file) if mode == "blur" else None
    if mask_file is not None and mode == "blur" and mask is None:
        return Path(src).read_bytes()
    if not available():
        raise NadirError("jpegtran introuvable (paquet libjpeg-turbo-progs) : nadir indisponible")
    with Image.open(src) as im:
        if not isinstance(im, JpegImagePlugin.JpegImageFile):  # JPEG, or MPO (GoPro: main picture + preview)
            raise NadirError("Pas une image JPEG")
        W, H = im.size
        qt = im.quantization
        sub = JpegImagePlugin.get_sampling(im)
    orig = Path(src).read_bytes()
    tail, size0 = _mpf_tail(orig)  # MPO: the preview after the main picture, put back unchanged
    mcu = 16 if sub == 2 else 8  # 4:2:0 -> 16 rows per MCU
    if H % mcu:
        raise NadirError(f"Hauteur de l'image ({H} px) non multiple de {mcu} : nadir impossible sans recompression")
    geo = Geo(W, H, mask_band_deg(mask) if mask is not None else _band_deg(mode, size), mcu)
    raw = _run([jpegtran(), "-copy", "none", "-crop", f"{W}x{geo.Hb}+0+{geo.Y0}", str(src)])
    band = np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"), np.float32)
    if band.shape[:2] != (geo.Hb, W):
        raise NadirError("Découpe de la bande du nadir inattendue")
    lb = geo.az_to_band(_layer(geo, band, mode, size, logo, mask, rotation))
    new = np.clip(lb[..., :3] + band * (1 - lb[..., 3:]) + 0.5, 0, 255).astype(np.uint8)
    with tempfile.TemporaryDirectory(prefix="pss-nadir-") as d:
        bp = Path(d) / "band.jpg"
        Image.fromarray(new).save(bp, "JPEG", qtables=qt, subsampling=sub)  # same tables, same subsampling
        img = _run([jpegtran(), "-copy", "none", "-drop", f"+0+{geo.Y0}", str(bp), str(src)])
        out = _rebuild(img, orig[:size0])  # jpegtran only gives the image data; the header is the source's
        if tail:
            out = _mpf_reattach(out, tail, size0)
        diff = meta_diff(out, orig)
        if diff:  # never lose a tag
            raise NadirError(f"Métadonnées modifiées ({diff}) : nadir non appliqué")
        op = Path(d) / "out.jpg"
        op.write_bytes(out)
        top = lambda f: _run([jpegtran(), "-copy", "none", "-crop", f"{W}x{geo.Y0}+0+0", str(f)])
        a, b = top(src), top(op)
        if a != b and not np.array_equal(np.asarray(Image.open(io.BytesIO(a))), np.asarray(Image.open(io.BytesIO(b)))):
            raise NadirError("Image modifiée hors de la bande du nadir : nadir non appliqué")
    return out


# ------------------------------------------------------------------ preview
@functools.lru_cache(maxsize=1)
def sample_image() -> bytes:
    """Synthetic 360° picture (road, grass, sky, dark camera pole at the nadir) for the preview without photos."""
    W, H = 2048, 1024
    t = (np.arange(H, dtype=np.float32)[:, None] + 0.5) / H * np.pi
    p = (np.arange(W, dtype=np.float32)[None, :] + 0.5) / W * 2 * np.pi
    th = np.pi - t
    r = 2.0 * np.tan(np.clip(th, 0, 1.5))
    gx, gy = r * np.cos(p), r * np.sin(p)
    n = np.sin(gx * 3.1) * np.sin(gy * 2.3) + 0.5 * np.sin(gx * 9 + gy * 7)
    road = (np.abs(gy) < 1.2)[..., None]
    ground = np.where(road, np.dstack([75 + 12 * n] * 3), np.dstack([70 + 10 * n, 110 + 18 * n, 50 + 8 * n]))
    lat = np.broadcast_to(np.pi / 2 - t, (H, W))
    sky = np.dstack([100 + 110 * (1 - lat / 1.57), 155 + 80 * (1 - lat / 1.57), np.full((H, W), 230.0)])
    img = np.where((t > np.pi / 2)[..., None], ground, sky)
    deg = np.broadcast_to(np.degrees(th), (H, W))
    pole = np.clip((10 - deg) / 1.5, 0, 1) + np.clip((2.5 - np.abs(deg * np.sin(p - 1.57))) / 0.6, 0, 1) * (deg < 22) * (np.cos(p - 1.57) > 0)
    pole = np.clip(pole, 0, 1)[..., None]
    img = img * (1 - pole) + np.array([30, 30, 33]) * pole
    buf = io.BytesIO()
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=90, subsampling=2)
    return buf.getvalue()


def preview(src: Path | bytes | None, mode: str, size: float, logo: Path | None = None, px: int = 360,
            shape: str = "disc", mask_file: Path | None = None, rotation: float = 0) -> bytes:
    """JPEG of the view looking down (nadir at the centre), with the blur or logo, from a reduced decoding.
    shape "mask": fixed view of +-84 degrees (the frame of the drawing), covered by the drawn zone if any."""
    drawing = shape == "mask" and mode == "blur"
    mask = load_mask(mask_file) if drawing else None
    if mode != "none":
        _check(mode, size)
    im = Image.open(src if isinstance(src, Path) else io.BytesIO(src or sample_image()))
    if isinstance(src, Path):
        im.draft("RGB", (im.width // 4, im.height // 4))  # fast reduced JPEG decoding
    im = im.convert("RGB")
    W, H = im.size
    geo = Geo(W, H, MASK_VIEW if drawing else min(90.0, _band_deg("logo", size) * 1.3))
    band = np.asarray(im.crop((0, geo.Y0, W, H)), np.float32)
    az = geo.band_to_az(band)
    if mode != "none" and not (drawing and mask is None):
        layer = _layer(geo, band, mode, size, logo, mask, rotation)
        az = layer[..., :3] + az * (1 - layer[..., 3:])
    out = Image.fromarray(np.clip(az + 0.5, 0, 255).astype(np.uint8))
    rad = int(geo.deg_b * geo.s)
    ctr = int(geo.c)
    out = out.crop((ctr - rad, ctr - rad, ctr + rad, ctr + rad)).resize((px, px), Image.LANCZOS)
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=85)
    return buf.getvalue()

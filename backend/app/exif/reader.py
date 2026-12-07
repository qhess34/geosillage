"""Batch EXIF/XMP reading with ExifTool (one process per batch, never writes)."""

import json
import re
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone

from .. import config

TAGS = [
    "-FileSize#",
    "-FileModifyDate",
    "-Make",
    "-Model",
    "-ImageWidth",
    "-ImageHeight",
    "-DateTimeOriginal",
    "-SubSecTimeOriginal",
    "-SubSecDateTimeOriginal",
    "-Composite:GPSDateTime",
    "-Composite:GPSLatitude",
    "-Composite:GPSLongitude",
    "-Composite:GPSAltitude",
    "-GPSImgDirection",
    "-GPSImgDirectionRef",
    "-GPSTrack",
    "-GPSDOP",
    "-XMP-GPano:ProjectionType",
    "-XMP-GPano:UsePanoramaViewer",
    "-XMP-GPano:FullPanoWidthPixels",
    "-XMP-GPano:PosePitchDegrees",
    "-XMP-GPano:PoseRollDegrees",
]

_DT_RE = re.compile(r"^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$")


@dataclass
class PhotoMeta:
    path: str
    ts: float | None = None
    ts_text: str | None = None
    gps_ts: float | None = None
    lat: float | None = None
    lon: float | None = None
    alt: float | None = None
    heading: float | None = None
    heading_ref: str | None = None
    gps_track: float | None = None
    gps_dop: float | None = None
    make: str | None = None
    model: str | None = None
    width: int | None = None
    height: int | None = None
    projection: str | None = None
    is_360: bool = False
    maybe_360: bool = False  # 2:1 picture without GPano projection: only a hint, confirmed by the user at import
    pitch: float | None = None  # XMP-GPano pose of the file (read only)
    roll: float | None = None
    error: str | None = None
    issues: dict | None = None  # what could not be read, {code: detail} (see diagnose)


def parse_datetime(value, naive_as_utc=True) -> tuple[float | None, bool]:
    """Parse an EXIF date. Returns (epoch seconds, had_timezone).

    Camera clocks have no timezone: the naive wall-clock time is stored as if it were UTC so that
    ordering and differences are correct; the timezone offset (if any) is ignored on purpose.
    """
    if not isinstance(value, str):
        return None, False
    m = _DT_RE.match(value.strip())
    if not m:
        return None, False
    y, mo, d, h, mi, s, frac, tz = m.groups()
    try:
        dt = datetime(int(y), int(mo), int(d), int(h), int(mi), int(s), tzinfo=timezone.utc)
    except ValueError:
        return None, False
    if y == "0000":
        return None, False
    ts = dt.timestamp() + (float(frac) if frac else 0.0)
    return ts, tz is not None


def _num(v):
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def to_meta(d: dict) -> PhotoMeta:
    m = PhotoMeta(path=d["SourceFile"])
    # Capture time: prefer the composite with sub-seconds, then DateTimeOriginal + SubSecTimeOriginal
    ts, _ = parse_datetime(d.get("SubSecDateTimeOriginal"))
    if ts is None:
        ts, _ = parse_datetime(d.get("DateTimeOriginal"))
        sub = d.get("SubSecTimeOriginal")
        if ts is not None and sub not in (None, ""):
            digits = re.sub(r"\D", "", str(sub))
            if digits:
                ts += float("0." + digits)
    m.ts = ts
    m.ts_text = d.get("SubSecDateTimeOriginal") or d.get("DateTimeOriginal")
    m.gps_ts, _ = parse_datetime(d.get("GPSDateTime"))
    m.lat, m.lon, m.alt = _num(d.get("GPSLatitude")), _num(d.get("GPSLongitude")), _num(d.get("GPSAltitude"))
    m.heading = _num(d.get("GPSImgDirection"))
    m.heading_ref = d.get("GPSImgDirectionRef")
    m.gps_track = _num(d.get("GPSTrack"))
    m.gps_dop = _num(d.get("GPSDOP"))
    m.make = str(d["Make"]).strip() if d.get("Make") is not None else None
    m.model = str(d["Model"]).strip() if d.get("Model") is not None else None
    m.width = int(d["ImageWidth"]) if _num(d.get("ImageWidth")) else None
    m.height = int(d["ImageHeight"]) if _num(d.get("ImageHeight")) else None
    m.projection = d.get("ProjectionType")
    m.pitch, m.roll = _num(d.get("PosePitchDegrees")), _num(d.get("PoseRollDegrees"))
    # 360° is declared by the XMP projection (UsePanoramaViewer / FullPanoWidthPixels only support it)
    m.is_360 = m.projection == "equirectangular"
    m.maybe_360 = not m.projection and bool(m.width and m.height and m.width == 2 * m.height)
    if d.get("Error"):
        m.error = str(d["Error"])
    return m


def read_batch(paths: list[str]) -> list[PhotoMeta]:
    """Read metadata for a batch of files with a single ExifTool call."""
    if not paths:
        return []
    with tempfile.NamedTemporaryFile("w", suffix=".args", encoding="utf-8", delete=True) as args:
        args.write("\n".join(paths) + "\n")
        args.flush()
        cmd = [config.EXIFTOOL, "-json", "-n", "-fast", "-charset", "filename=utf8", *TAGS, "-@", args.name]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        data = json.loads(res.stdout) if res.stdout.strip() else []
    except json.JSONDecodeError:
        data = []
    found = {d["SourceFile"]: to_meta(d) for d in data}
    out = []
    for p in paths:
        out.append(found.get(p) or PhotoMeta(path=p, error=(res.stderr.strip() or "unreadable")[:500]))
    return out


def dump_all(path: str) -> dict:
    """Full tag dump (groups, duplicates, unknown tags) for the study/inspection screen."""
    res = subprocess.run(
        [config.EXIFTOOL, "-json", "-G1", "-a", "-s", "-u", path],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    data = json.loads(res.stdout or "[{}]")
    return data[0] if data else {}


# Raw tags read (only for photos with something missing) to explain why a value could not be read
DIAG_TAGS = [
    "-GPS:GPSVersionID", "-GPS:GPSLatitude", "-GPS:GPSLatitudeRef", "-GPS:GPSLongitude", "-GPS:GPSLongitudeRef",
    "-XMP:GPSLatitude", "-XMP:GPSLongitude", "-XMP-GPano:all",
]


def _raw_tags(paths: list[str]) -> dict[str, dict]:
    with tempfile.NamedTemporaryFile("w", suffix=".args", encoding="utf-8", delete=True) as args:
        args.write("\n".join(paths) + "\n")
        args.flush()
        cmd = [config.EXIFTOOL, "-json", "-n", "-fast", "-G1", "-a", "-charset", "filename=utf8", *DIAG_TAGS, "-@", args.name]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        return {d["SourceFile"]: d for d in json.loads(res.stdout or "[]")}
    except json.JSONDecodeError:
        return {}


def _gps_reason(raw: dict, m: PhotoMeta) -> str:
    """Why no usable position: none (no GPS block), xmp_only (coordinates in XMP only), no_ref (N/S or E/W
    reference missing), zero (0,0: no fix), partial (a coordinate is missing or unreadable), empty (GPS block
    without coordinates)."""
    la, lo = raw.get("GPS:GPSLatitude"), raw.get("GPS:GPSLongitude")
    if m.lat == 0 and m.lon == 0 or la == 0 and lo == 0:
        return "zero"
    if la is None and lo is None:
        if raw.get("XMP:GPSLatitude") is not None or raw.get("XMP-exif:GPSLatitude") is not None:
            return "xmp_only"
        return "empty" if any(k.startswith("GPS:") for k in raw) else "none"
    if la is None or lo is None:
        return "partial"
    if raw.get("GPS:GPSLatitudeRef") is None or raw.get("GPS:GPSLongitudeRef") is None:
        return "no_ref"
    return "partial"


def diagnose(metas: list[PhotoMeta]) -> None:
    """Fill `issues` of each photo: {code: detail}. Codes: unreadable (ExifTool message), no_date, no_gps (detail =
    reason, see _gps_reason), no_gps_time, no_projection. Changes nothing of what was read."""
    todo = [m for m in metas if not m.error and (m.lat is None or m.lon is None or (m.lat == 0 and m.lon == 0))]
    raw = _raw_tags([m.path for m in todo]) if todo else {}
    for m in metas:
        iss: dict[str, str] = {}
        if m.error or not m.width:
            iss["unreadable"] = m.error or "no image size"
        else:
            if m.ts is None:
                iss["no_date"] = ""
            if m.lat is None or m.lon is None or (m.lat == 0 and m.lon == 0):
                iss["no_gps"] = _gps_reason(raw.get(m.path, {}), m)
            if m.gps_ts is None:
                iss["no_gps_time"] = ""
            if not m.projection:
                iss["no_projection"] = ""
        m.issues = iss

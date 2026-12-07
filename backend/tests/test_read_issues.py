"""Why values could not be read at import (reader.diagnose, summary['read_issues'])."""

import shutil
import subprocess

from fastapi.testclient import TestClient

from app import config, main
from app.exif import reader

from .test_import import wait_jobs


def _exif(path, *args):
    subprocess.run([config.EXIFTOOL, "-overwrite_original", "-q", *args, str(path)], check=True)


def _first(samples, dst):
    shutil.copy(samples / "100GOPRO" / "GSAC0050.JPG", dst)
    return dst


def _diag(path):
    m = reader.read_batch([str(path)])
    reader.diagnose(m)
    return m[0].issues


def test_complete_photo_has_no_gps_problem(samples, tmp_path):
    iss = _diag(_first(samples, tmp_path / "ok.jpg"))
    assert "no_gps" not in iss and "no_date" not in iss and "no_projection" not in iss


def test_no_gps_block(samples, tmp_path):
    p = _first(samples, tmp_path / "a.jpg")
    _exif(p, "-gps:all=", "-xmp:gps*=")
    iss = _diag(p)
    assert iss["no_gps"] == "none" and "no_gps_time" in iss


def test_gps_without_reference(samples, tmp_path):
    p = _first(samples, tmp_path / "b.jpg")
    _exif(p, "-GPSLatitudeRef=", "-GPSLongitudeRef=")
    assert _diag(p)["no_gps"] == "no_ref"


def test_gps_zero(samples, tmp_path):
    p = _first(samples, tmp_path / "c.jpg")
    _exif(p, "-GPSLatitude=0", "-GPSLongitude=0", "-GPSLatitudeRef=N", "-GPSLongitudeRef=E")
    assert _diag(p)["no_gps"] == "zero"


def test_gps_in_xmp_only(samples, tmp_path):
    p = _first(samples, tmp_path / "d.jpg")
    _exif(p, "-gps:all=", "-XMP:GPSLatitude=45.5", "-XMP:GPSLongitude=3.5")
    assert _diag(p)["no_gps"] in ("xmp_only", "none")  # none if this ExifTool version does not expose XMP-exif GPS


def test_no_gpano_and_no_date(samples, tmp_path):
    p = _first(samples, tmp_path / "e.jpg")
    _exif(p, "-xmp-gpano:all=", "-DateTimeOriginal=", "-SubSecDateTimeOriginal=", "-CreateDate=")
    iss = _diag(p)
    assert "no_projection" in iss and "no_date" in iss


def test_corrupted_file(tmp_path):
    bad = tmp_path / "x.jpg"
    bad.write_bytes(b"not a jpeg")
    iss = _diag(bad)
    assert iss["unreadable"] and set(iss) == {"unreadable"}


def test_summary_groups_and_all_no_gps(samples, tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    for i in range(3):
        p = _first(samples, src / f"p{i}.jpg")
        _exif(p, "-gps:all=", f"-DateTimeOriginal=2024:05:01 10:00:0{i}", f"-SubSecDateTimeOriginal=2024:05:01 10:00:0{i}")
    client = TestClient(main.app)
    pid = client.post("/api/projects", json={"name": "t"}).json()["id"]
    client.post(f"/api/projects/{pid}/import", json={"paths": [str(src)]})
    wait_jobs(client, pid)
    s = client.get(f"/api/projects/{pid}").json()["summary"]
    assert s["all_no_gps"] is True
    g = next(x for x in s["read_issues"] if x["code"] == "no_gps")
    assert g["detail"] == "none" and g["count"] == 3 and len(g["photos"]) == 3

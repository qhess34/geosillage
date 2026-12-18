"""Nadir blur / logo (#80): only the bottom MCU rows change, APP segments kept, settings and preview API."""

import hashlib
import json
import io
import struct
import subprocess

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import main, nadir

pytestmark = pytest.mark.skipif(not nadir.available(), reason="jpegtran absent (libjpeg-turbo-progs)")
EN = {"Accept-Language": "en"}


def _photo(path, W=1024, H=512, sub=2):
    """Equirectangular JPEG with EXIF + XMP (ExifTool) and a fake GoPro APP6 segment."""
    im = Image.effect_mandelbrot((W, H), (-2, -1.2, 1, 1.2), 60).convert("RGB")
    im.save(path, "JPEG", quality=88, subsampling=sub)
    subprocess.run(["exiftool", "-q", "-overwrite_original", "-Make=GoPro", "-GPSLatitude=43.6", "-GPSLatitudeRef=N",
                    "-XMP-GPano:ProjectionType=equirectangular", str(path)], check=True)
    b = path.read_bytes()
    app6 = b"GoPro\0" + hashlib.sha256(b"gpmf").digest() * 8
    pos = 4 + struct.unpack(">H", b[4:6])[0] if b[2:4] == b"\xff\xe0" else 2  # after JFIF APP0
    path.write_bytes(b[:pos] + b"\xff\xe6" + struct.pack(">H", len(app6) + 2) + app6 + b[pos:])
    return path


def _crop(data: bytes, W, h, tmp):
    p = tmp / "c.jpg"
    p.write_bytes(data)
    return subprocess.run(["jpegtran", "-copy", "none", "-crop", f"{W}x{h}+0+0", str(p)], capture_output=True, check=True).stdout


@pytest.mark.parametrize("mode", ["blur", "logo"])
def test_render_keeps_everything_outside_the_band(tmp_path, mode):
    src = _photo(tmp_path / "a.jpg")
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (200, 100), (200, 30, 30, 200)).save(logo)
    out = nadir.render(src, mode, 25, logo)
    geo = nadir.Geo(1024, 512, nadir._band_deg(mode, 25), 16)
    assert 0 < geo.Y0 < 512 and geo.Y0 % 16 == 0
    orig = src.read_bytes()
    # DCT coefficients above the band: identical byte for byte (lossless crop of both files)
    assert _crop(out, 1024, geo.Y0, tmp_path) == _crop(orig, 1024, geo.Y0, tmp_path)
    assert nadir.app_segments(out) == nadir.app_segments(orig)  # EXIF, XMP, APP6 unchanged
    a = Image.open(io.BytesIO(out))
    assert a.size == (1024, 512) and Image.open(src).quantization == a.quantization
    diff = [abs(x - y) for x, y in zip(a.convert("L").crop((0, 500, 1024, 512)).getdata(), Image.open(src).convert("L").crop((0, 500, 1024, 512)).getdata())]
    assert max(diff) > 8  # the nadir did change
    assert src.read_bytes() == orig  # the source is never written


def test_render_refuses_height_not_multiple_of_16(tmp_path):
    src = _photo(tmp_path / "a.jpg", 1000, 500)
    with pytest.raises(nadir.NadirError, match="non multiple de 16"):
        nadir.render(src, "blur", 25)


def test_render_without_logo(tmp_path):
    with pytest.raises(nadir.NadirError, match="Aucun logo"):
        nadir.render(_photo(tmp_path / "a.jpg"), "logo", 25, tmp_path / "absent.png")


def test_settings_defaults_logo_and_preview(tmp_path, samples):
    with TestClient(main.app) as c:
        assert c.get("/api/nadir").json() == {"available": True, "logo": False, "defaults": {"nadir_mode": "none", "nadir_size": 25.0}}
        assert c.put("/api/nadir/defaults", json={"nadir_mode": "blur", "nadir_size": 30}).status_code == 200
        pid = c.post("/api/projects", json={"name": "N"}).json()["id"]
        s = c.get(f"/api/projects/{pid}").json()["settings"]
        assert (s["nadir_mode"], s["nadir_size"]) == ("blur", 30)  # new project: global defaults
        r = c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "logo", "nadir_size": 20}})
        assert r.json()["settings"]["nadir_mode"] == "logo"
        r = c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "x"}}, headers=EN)
        assert r.status_code == 422 and "nadir" in r.json()["detail"]
        assert c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_size": 80}}).status_code == 422
        # logo: PNG only, stored in DATA_DIR
        assert c.put("/api/nadir/logo", content=b"not a png", headers=EN).json()["detail"] == "The logo must be a PNG picture"
        assert c.get(f"/api/nadir/preview?mode=logo&size=20", headers=EN).json()["detail"] == "No logo: choose a PNG picture in the settings"
        buf = io.BytesIO()
        Image.new("RGBA", (64, 64), (0, 0, 255, 255)).save(buf, "PNG")
        assert c.put("/api/nadir/logo", content=buf.getvalue()).status_code == 204
        assert nadir.logo_path().is_file() and c.get("/api/nadir").json()["logo"]
        # preview: sample without photos, then a photo of the project
        for url in ("/api/nadir/preview?mode=blur&size=25", f"/api/projects/{pid}/nadir/preview?mode=logo&size=20"):
            r = c.get(url)
            assert r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (360, 360)
        c.post(f"/api/projects/{pid}/import", json={"paths": [str(samples)]})
        from app import jobs
        jobs.wait_project(pid)
        r = c.get(f"/api/projects/{pid}/nadir/preview?mode=none&size=25")
        assert r.status_code == 200
        assert c.delete("/api/nadir/logo").status_code == 204 and not nadir.logo_path().exists()


def _export(c, pid, out):
    from .test_import import wait_jobs

    props = c.get(f"/api/projects/{pid}/sequences/proposals").json()
    c.post(f"/api/projects/{pid}/sequences/bulk", json={"segments": [[p["start_idx"], p["end_idx"]] for p in props[:1]]})
    c.post(f"/api/projects/{pid}/export", json={"out_dir": str(out), "panoramax_compat": True})
    j = wait_jobs(c, pid)[0]
    assert j["state"] == "done", j["message"]
    return json.loads(next(out.glob("*/.pss-export.json")).read_text())["report"]


def test_export_copy_covers_the_nadir(samples, tmp_path, monkeypatch):
    from .test_import import wait_jobs

    with TestClient(main.app) as c:
        pid = c.post("/api/projects", json={"name": "E"}).json()["id"]
        c.post(f"/api/projects/{pid}/import", json={"paths": [str(samples)]})
        wait_jobs(c, pid)
        c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "blur", "nadir_size": 20}})
        rep = _export(c, pid, tmp_path / "out")
        assert rep["nadir"] == "blur" and rep["nadir_applied"] == rep["count"] > 0 and rep["problems"] == {}
        f = sorted((tmp_path / "out").glob("*/0001_*"))[0]
        src = next(samples.rglob(f.name.split("_", 1)[1]))
        geo = nadir.Geo(512, 256, nadir._band_deg("blur", 20), 16)
        assert _crop(f.read_bytes(), 512, geo.Y0, tmp_path) == _crop(src.read_bytes(), 512, geo.Y0, tmp_path)
        assert f.read_bytes() != src.read_bytes()

        # jpegtran fails: the photo is copied without the nadir and the problem is reported
        def boom(*a):
            raise nadir.NadirError("jpegtran a échoué : test")

        monkeypatch.setattr(nadir, "render", boom)
        rep = _export(c, pid, tmp_path / "out2")
        assert rep["nadir_applied"] == 0 and rep["problems"] == {} and len(rep["nadir_failed"]) == rep["count"]
        assert all(v == "jpegtran a échoué : test" for v in rep["nadir_failed"].values())
        f = sorted((tmp_path / "out2").glob("*/0001_*"))[0]
        assert _crop(f.read_bytes(), 512, 256, tmp_path) == _crop(src.read_bytes(), 512, 256, tmp_path)  # same image


def test_nadir_only_in_copy_mode(tmp_path):
    from app import db, exporter

    pid = db.create_project("M", meta={"settings": {"nadir_mode": "blur"}})
    with db.open_project(pid) as conn:
        assert exporter._nadir_config(conn, "copy")[0] == "blur"
        assert exporter._nadir_config(conn, "move") is None and exporter._nadir_config(conn, "in_place") is None
        db.set_meta(conn, "kind", "panoramax")
        assert exporter._nadir_config(conn, "copy") is None

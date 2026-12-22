"""Nadir blur / logo (#80): only the bottom MCU rows change, APP segments kept, settings and preview API."""

import hashlib
import json
import io
import struct
import subprocess
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import config, main, nadir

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


def _png(size=(64, 64), colour=(0, 0, 255, 255)):
    buf = io.BytesIO()
    Image.new("RGBA", size, colour).save(buf, "PNG")
    return buf.getvalue()


def _profile(c, pid, name="", prid=None, **values):
    body = {"project_id": pid, "nadir_mode": "none", "nadir_size": 25, **values}
    if prid:
        return c.put(f"/api/nadir/profiles/{prid}", json=body)
    return c.post("/api/nadir/profiles", json={**body, "name": name}, headers=EN)


def test_settings_logo_and_preview(tmp_path, samples):
    with TestClient(main.app) as c:
        pid = c.post("/api/projects", json={"name": "N"}).json()["id"]
        r = c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "logo", "nadir_size": 20}})
        assert r.json()["settings"]["nadir_mode"] == "logo"
        r = c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "x"}}, headers=EN)
        assert r.status_code == 422 and "nadir" in r.json()["detail"]
        assert c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_size": 76}}).status_code == 422
        assert c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_size": 75}}).status_code == 200
        c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_size": 20}})
        assert c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_logo_rotation": 360}}).status_code == 422
        # logo: PNG only, per project
        url = f"/api/projects/{pid}/nadir/logo"
        assert c.put(url, content=b"not a png", headers=EN).json()["detail"] == "The logo must be a PNG picture"
        assert c.get("/api/nadir/preview?mode=logo&size=20", headers=EN).json()["detail"] == "No logo: choose a PNG picture in the settings"
        assert c.put(url, content=_png()).status_code == 204
        assert c.get(url).status_code == 200 and c.get(f"/api/nadir?project={pid}").json()["logo"]
        # preview: sample without photos, then a photo of the project
        for url in ("/api/nadir/preview?mode=blur&size=25", f"/api/projects/{pid}/nadir/preview?mode=logo&size=20&rotation=90"):
            r = c.get(url)
            assert r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (360, 360)
        c.post(f"/api/projects/{pid}/import", json={"paths": [str(samples)]})
        from app import jobs
        jobs.wait_project(pid)
        r = c.get(f"/api/projects/{pid}/nadir/preview?mode=none&size=25")
        assert r.status_code == 200
        assert c.delete(f"/api/projects/{pid}/nadir/logo").status_code == 204
        assert c.get(f"/api/projects/{pid}/nadir/logo").status_code == 404
        c.post(f"/api/projects/{pid}/undo")  # the removal is undone: the logo is back
        assert c.get(f"/api/projects/{pid}/nadir/logo").status_code == 200


def test_profiles_crud_apply_and_undo(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "PROJECTS_DIR", tmp_path / "projects")
    with TestClient(main.app) as c:
        assert [p["id"] for p in c.get("/api/nadir").json()["profiles"]] == ["default"]
        a = c.post("/api/projects", json={"name": "A"}).json()["id"]
        c.put(f"/api/projects/{a}/nadir/logo", content=_png())
        c.put(f"/api/projects/{a}/nadir/mask", content=_mask_png([(0, 0, 9, 9)]))
        r = _profile(c, a, " Casque ", nadir_mode="logo", nadir_size=30, nadir_shape="mask", nadir_logo_rotation=90)
        assert r.status_code == 201 and r.json()["name"] == "Casque" and r.json()["logo"]
        prid = r.json()["id"]
        assert _profile(c, a, "casque").json()["detail"] == "A profile already has this name"
        assert _profile(c, a, "x" * 61).status_code == 400
        assert c.patch(f"/api/nadir/profiles/{prid}", json={"name": "Perche"}).json()["name"] == "Perche"
        for r in (c.patch("/api/nadir/profiles/default", json={"name": "Z"}), c.delete("/api/nadir/profiles/default")):
            assert r.status_code == 400
        assert c.delete("/api/nadir/profiles/nope").status_code == 404

        b = c.post("/api/projects", json={"name": "B"}).json()["id"]
        c.patch(f"/api/projects/{b}", json={"settings": {"stop_min": 5}})
        s = c.post(f"/api/projects/{b}/nadir/profile/{prid}").json()["settings"]
        assert (s["nadir_mode"], s["nadir_size"], s["nadir_logo_rotation"]) == ("logo", 30, 90)
        assert c.get(f"/api/projects/{b}/nadir/logo").content == c.get(f"/api/projects/{a}/nadir/logo").content
        assert c.get(f"/api/projects/{b}/nadir/mask").status_code == 200
        c.patch(f"/api/projects/{b}", json={"settings": {"stop_min": 6}})
        c.post(f"/api/projects/{b}/undo")  # the profile is undone, not the other settings
        s = c.get(f"/api/projects/{b}").json()["settings"]
        assert (s["nadir_mode"], s["nadir_logo_rotation"], s["stop_min"]) == ("none", 0, 6)
        assert c.get(f"/api/projects/{b}/nadir/logo").status_code == 404
        c.post(f"/api/projects/{b}/redo")
        assert c.get(f"/api/projects/{b}").json()["settings"]["nadir_mode"] == "logo"

        # the default profile can be overwritten; new projects take it
        assert _profile(c, a, prid="default", nadir_mode="blur", nadir_size=33).status_code == 200
        d = c.post("/api/projects", json={"name": "D"}).json()["id"]
        assert c.get(f"/api/projects/{d}").json()["settings"]["nadir_size"] == 33
        assert c.get(f"/api/projects/{d}/nadir/logo").status_code == 200
        assert c.delete(f"/api/nadir/profiles/{prid}").status_code == 204
        assert c.get(f"/api/projects/{b}/nadir/logo").status_code == 200  # projects keep their copy


def test_migration_of_the_former_defaults(tmp_path, monkeypatch):
    from app import db

    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "PROJECTS_DIR", tmp_path / "projects")
    (tmp_path / "defaults.json").write_text(json.dumps({"nadir_mode": "logo", "nadir_size": 18}))
    (tmp_path / "nadir_logo.png").write_bytes(_png())
    (tmp_path / "nadir_mask.png").write_bytes(_mask_png([(0, 0, 9, 9)]))
    old = db.create_project("Ancien", meta={"settings": {"nadir_mode": "logo"}})
    with TestClient(main.app) as c:
        p = c.get("/api/nadir").json()["profiles"][0]
        assert (p["id"], p["nadir_mode"], p["nadir_size"], p["logo"]) == ("default", "logo", 18, True)
        assert c.get(f"/api/projects/{old}/nadir/logo").content == _png()  # former global logo
        new = c.post("/api/projects", json={"name": "Nouveau"}).json()["id"]
        assert c.get(f"/api/projects/{new}/nadir/logo").status_code == 200
        assert c.get(f"/api/projects/{new}/nadir/mask").status_code == 200
        c.put(f"/api/projects/{new}/nadir/logo", content=_png((8, 8)))
        assert (tmp_path / "nadir_logo.png").read_bytes() == _png()  # nothing lost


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
        assert exporter._nadir_config(conn, "copy", pid)[0] == "blur"
        assert exporter._nadir_config(conn, "move") is None and exporter._nadir_config(conn, "in_place") is None
        db.set_meta(conn, "kind", "panoramax")
        assert exporter._nadir_config(conn, "copy") is None


# ------------------------------------------------------------------ drawn zone
def _mask_png(shapes=()):
    """672 x 672 RGBA mask (alpha = covered): `shapes` = (cx, cy, rx, ry) ellipses in degrees from the nadir (x right, y down)."""
    from PIL import ImageDraw

    im = Image.new("RGBA", (nadir.MASK_PX, nadir.MASK_PX), (255, 255, 255, 0))
    d = ImageDraw.Draw(im)
    k, c = nadir.MASK_PX / (2 * nadir.MASK_VIEW), nadir.MASK_PX / 2
    for cx, cy, rx, ry in shapes:
        d.ellipse((c + (cx - rx) * k, c + (cy - ry) * k, c + (cx + rx) * k, c + (cy + ry) * k), fill=(255, 255, 255, 255))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def test_drawn_zone_render(tmp_path):
    src = _photo(tmp_path / "a.jpg")
    mp = tmp_path / "m.png"
    nadir.save_mask(_mask_png([(8, 0, 14, 6), (-10, 12, 5, 5)]), mp)  # arbitrary, off-centre shape
    top = nadir.mask_theta_max(nadir.load_mask(mp) > 0.5)
    assert 21 < top < 23.5
    out = nadir.render(src, "blur", 25, None, mp)
    orig = src.read_bytes()
    geo = nadir.Geo(1024, 512, top + nadir.FEATHER + 2, 16)  # band = highest point of the zone + fade, MCU rounded
    assert geo.Y0 % 16 == 0 and geo.Y0 < nadir.Geo(1024, 512, nadir._band_deg("blur", 10), 16).Y0  # higher than a 10° disc
    assert _crop(out, 1024, geo.Y0, tmp_path) == _crop(orig, 1024, geo.Y0, tmp_path)  # above the band: same bytes
    assert nadir.app_segments(out) == nadir.app_segments(orig)
    a, b = Image.open(io.BytesIO(out)).convert("L"), Image.open(src).convert("L")
    assert a.size == (1024, 512) and Image.open(io.BytesIO(out)).quantization == Image.open(src).quantization
    assert max(abs(x - y) for x, y in zip(a.crop((0, 470, 1024, 512)).getdata(), b.crop((0, 470, 1024, 512)).getdata())) > 20
    # an empty or missing zone: nothing is done
    assert nadir.render(src, "blur", 25, None, tmp_path / "none.png") == orig


def test_drawn_zone_validation_and_api(tmp_path, samples):
    with TestClient(main.app) as c:
        pid = c.post("/api/projects", json={"name": "Z"}).json()["id"]
        url = f"/api/projects/{pid}/nadir/mask"
        assert c.get(url).status_code == 404
        assert c.put(url, content=_mask_png(), headers=EN).json()["detail"] == "Empty zone: draw the area to blur"
        assert c.put(url, content=_mask_png([(0, 0, 76, 76)]), headers=EN).json()["detail"] == "The zone goes beyond 75° from the nadir"
        assert c.put(url, content=b"x", headers=EN).status_code == 400
        assert c.put(url, content=_mask_png([(0, 0, 40, 40)])).status_code == 204
        assert Image.open(io.BytesIO(c.get(url).content)).size == (672, 672)
        assert c.put("/api/projects/not-an-id/nadir/mask", content=_mask_png([(0, 0, 9, 9)])).status_code in (404, 400)
        r = c.get(f"/api/projects/{pid}/nadir/preview?mode=blur&shape=mask")
        assert r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (360, 360)
        assert c.delete(url).status_code == 204 and c.get(url).status_code == 404


def test_export_with_drawn_zone(samples, tmp_path):
    from app import db, exporter
    from .test_import import wait_jobs

    with TestClient(main.app) as c:
        pid = c.post("/api/projects", json={"name": "EZ"}).json()["id"]
        c.post(f"/api/projects/{pid}/import", json={"paths": [str(samples)]})
        wait_jobs(c, pid)
        c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "blur", "nadir_shape": "mask"}})
        with db.open_project(pid) as conn:
            assert exporter._nadir_config(conn, "copy", pid) is None  # empty zone: no processing
        c.put(f"/api/projects/{pid}/nadir/mask", content=_mask_png([(0, 0, 12, 12)]))
        with db.open_project(pid) as conn:
            assert exporter._nadir_config(conn, "copy", pid)[3].parent == config.DATA_DIR / "nadir_assets"
        rep = _export(c, pid, tmp_path / "out")
        assert rep["nadir"] == "blur" and rep["nadir_applied"] == rep["count"] > 0 and rep["nadir_failed"] == {}


def _zone(*ops):
    """Float mask (672 x 672) from (kind, box, fill) ops in mask pixels, kind ellipse; fill 255 = covered, 0 = erased."""
    from PIL import ImageDraw

    im = Image.new("L", (nadir.MASK_PX, nadir.MASK_PX), 0)
    d = ImageDraw.Draw(im)
    for box, fill in ops:
        d.ellipse(box, fill=fill)
    return np.asarray(im, np.float32) / 255


def _view_layer(mask):
    """Composite of the drawn-zone layer over a noisy 150..210 band, and the band seen on the same view."""
    geo = nadir.Geo(1024, 512, nadir.MASK_VIEW)
    band = (np.random.default_rng(1).random((geo.Hb, 1024, 3)) * 60 + 150).astype(np.float32)
    lay = nadir._mask_blur_layer(geo, band, mask)
    az = geo.band_to_az(band)
    tha, _ = geo.az_theta_phi()
    return lay, az, lay[..., :3] + az * (1 - lay[..., 3:]), tha < geo.deg_b - 1


c = nadir.MASK_PX / 2
ZONES = {
    "ring": [((c - 100, c - 100, c + 100, c + 100), 255), ((c - 40, c - 40, c + 40, c + 40), 0)],
    "holes": [((c - 100, c - 100, c + 100, c + 100), 255), ((c - 60, c - 10, c - 40, c + 10), 0), ((c + 30, c + 30, c + 50, c + 50), 0)],
    "pieces": [((c - 150, c - 30, c - 60, c + 30), 255), ((c + 60, c - 30, c + 150, c + 30), 255), ((c - 20, c - 130, c + 20, c - 90), 255)],
}


@pytest.mark.parametrize("name", list(ZONES))
def test_drawn_zone_holes_and_pieces_have_no_stray_pixels(name):
    mask = _zone(*ZONES[name])
    lay, az, out, ok = _view_layer(mask)
    m = nadir._mask_on_view(nadir.Geo(1024, 512, nadir.MASK_VIEW), mask)
    assert out[ok].min() >= 149 and out[ok].max() <= 211  # no black: only colours of the picture
    far = lay[..., 3] == 0
    assert np.allclose(out[far & ok], az[far & ok], atol=1e-3)  # outside the zone and its fade: the picture itself
    # the deep part of an erased hole (or of the gap between pieces) shows the picture, not a fill
    if name == "ring":
        hole = np.hypot(*(np.mgrid[0 : m.shape[0], 0 : m.shape[1]] - (m.shape[0] - 1) / 2)) < 12
        assert lay[..., 3][hole].max() < 0.2


def test_drawn_zone_thin_erased_stroke_shows_the_picture_and_does_not_darken_the_fill():
    from PIL import ImageDraw

    im = Image.new("L", (nadir.MASK_PX, nadir.MASK_PX), 0)
    d = ImageDraw.Draw(im)
    d.ellipse((c - 100, c - 100, c + 100, c + 100), fill=255)
    d.line((c - 60, c, c + 60, c), fill=0, width=24)  # erased stroke through the zone
    mask = np.asarray(im, np.float32) / 255
    geo = nadir.Geo(1024, 512, nadir.MASK_VIEW)
    band = (np.random.default_rng(2).random((geo.Hb, 1024, 3)) * 60 + 150).astype(np.float32)
    az = geo.band_to_az(band)
    m = nadir._mask_on_view(geo, mask)
    dark = (m < 0.5) & (np.abs(np.mgrid[0 : geo.N, 0 : geo.N][0] - geo.c) < 3) & (np.abs(np.mgrid[0 : geo.N, 0 : geo.N][1] - geo.c) < 40)
    band2 = geo.az_to_band(np.where(dark[..., None], 5.0, az).astype(np.float32))  # dark picture under the stroke only
    lay = nadir._mask_blur_layer(geo, band2, mask)
    assert lay[int(geo.c), int(geo.c), 3] < 0.2  # the middle of the stroke lets the picture through
    zone = (m > 0.99) & ~dark
    fill = lay[..., :3][zone] / lay[..., 3:][zone]
    assert fill.min() > 100  # the dark stroke contents did not leak into the colours covering the zone


# ------------------------------------------------------------------ MPO (GoPro MAX / MAX 2: preview JPEG after the main one)
def _mpo(path, W=1024, H=512):
    im = Image.effect_mandelbrot((W, H), (-2, -1.2, 1, 1.2), 60).convert("RGB")
    pv = Image.effect_mandelbrot((W // 8, H // 8), (-1, -1, 1, 1), 30).convert("RGB")
    exif = Image.Exif()
    exif[0x010F] = "GoPro"
    xmp = (b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
           b'<rdf:Description xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:ProjectionType="equirectangular"/>'
           b'</rdf:RDF></x:xmpmeta>')
    im.save(path, "MPO", save_all=True, append_images=[pv], quality=88, exif=exif, xmp=xmp)
    return path


def _second(b: bytes) -> bytes:
    """Bytes of the 2nd image according to the MPF index."""
    mp = nadir._mpf(b)
    _, size, off = nadir._mpf_entries(b, mp)[1]
    return b[mp[1] + off : mp[1] + off + size]


def _validate(p):
    r = subprocess.run(["exiftool", "-validate", "-warning", "-a", "-s3", str(p)], capture_output=True, text=True)
    return sorted(line for line in r.stdout.splitlines() if "xpacket" not in line)


def _gopro(path):
    """MPO as the GoPro MAX writes it: image 1 declared ~1.7 kB shorter than it is."""
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))
    from make_samples import gopro_mpf

    path.write_bytes(gopro_mpf(path.read_bytes()))
    return path


@pytest.mark.parametrize("mode,gopro", [("blur", False), ("logo", False), ("blur", True)])
def test_render_mpo_keeps_the_preview_and_fixes_the_mpf_index(tmp_path, mode, gopro):
    src = _mpo(tmp_path / "a.jpg")
    if gopro:
        _gopro(src)
    assert Image.open(src).format == "MPO"
    orig = src.read_bytes()
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (200, 100), (200, 30, 30, 200)).save(logo)
    out = nadir.render(src, mode, 25, logo)
    geo = nadir.Geo(1024, 512, nadir._band_deg(mode, 25), 16)
    # outside the band: identical; APP segments identical except the MP entries (size of image 1, offset of image 2)
    assert _crop(out, 1024, geo.Y0, tmp_path) == _crop(orig, 1024, geo.Y0, tmp_path)
    a, b = nadir.app_segments(out), nadir.app_segments(orig)
    assert len(a) == len(b) and [x == y for x, y in zip(a, b)].count(False) == 1
    eo, en = nadir._mpf_entries(orig, nadir._mpf(orig)), nadir._mpf_entries(out, nadir._mpf(out))
    end = nadir._jpeg_end(orig)  # real end of image 1 (declared length is wrong on GoPro files)
    assert (end != eo[0][1]) == gopro and en[0][1] == len(out) - len(orig) + end
    assert out[en[0][1] - 2 : en[0][1]] == b"\xff\xd9" and en[0][1] != eo[0][1]
    assert _second(out) == _second(orig) and out.endswith(orig[end:])  # preview byte for byte
    p = tmp_path / "out.jpg"
    p.write_bytes(out)
    with Image.open(p) as r:
        assert r.format == "MPO" and r.n_frames == 2 and r.size == (1024, 512)
        r.seek(1)
        assert r.size == (128, 64)
    assert set(_validate(p)) <= set(_validate(src))  # no new ExifTool error or warning
    mp2 = lambda f: subprocess.run(["exiftool", "-b", "-MPImage2", str(f)], capture_output=True)
    assert mp2(p).stdout == _second(orig) and b"Error" not in mp2(p).stderr  # ExifTool follows the fixed index
    # ExifTool still reads it and can write it (export writes the tags after the nadir)
    subprocess.run(["exiftool", "-q", "-overwrite_original", "-GPSLatitude=44", str(p)], check=True)
    with Image.open(p) as r:
        assert r.n_frames == 2


def test_render_mpo_refuses_an_inconsistent_index(tmp_path):
    src = _mpo(tmp_path / "a.jpg")
    b = bytearray(src.read_bytes())
    mp = nadir._mpf(bytes(b))
    b[mp[3] + 4 : mp[3] + 8] = struct.pack(mp[2] + "I", 100)  # size of image 1: wrong
    src.write_bytes(bytes(b))
    with pytest.raises(nadir.NadirError, match="MPF incohérent"):
        nadir.render(src, "blur", 25)


def test_export_copy_of_mpo_samples(mpo_samples, tmp_path):
    from .test_import import wait_jobs

    with TestClient(main.app) as c:
        pid = c.post("/api/projects", json={"name": "M"}).json()["id"]
        c.post(f"/api/projects/{pid}/import", json={"paths": [str(mpo_samples)]})
        wait_jobs(c, pid)
        c.patch(f"/api/projects/{pid}", json={"settings": {"nadir_mode": "blur", "nadir_size": 20}})
        rep = _export(c, pid, tmp_path / "out")
        assert rep["nadir_applied"] == rep["count"] > 0 and not rep.get("nadir_failed") and rep["problems"] == {}
        f = sorted((tmp_path / "out").glob("*/0001_*"))[0]
        src = next(mpo_samples.rglob(f.name.split("_", 1)[1]))
        assert Image.open(src).format == "MPO"
        with Image.open(f) as r:
            assert r.format == "MPO" and r.n_frames == 2
        assert _second(f.read_bytes()) == _second(src.read_bytes())


# ------------------------------------------------------------------ real GoPro MAX layout
def _seg(marker: int, payload: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def _body(im, **kw) -> bytes:
    """Tables + image data of a plain JPEG (its APP segments removed)."""
    f = io.BytesIO()
    im.save(f, "JPEG", quality=88, **kw)
    b = f.getvalue()
    segs, _ = nadir._header(b)
    return b"".join(b[s:e] for m, s, e in segs if not nadir._is_meta(m)) + b[nadir._header(b)[1]:]


def _exif_be() -> bytes:
    """Big-endian EXIF: IFD0 (Make, Model, ExifIFD pointer) -> ExifIFD (MakerNote ~2 kB, DateTimeOriginal)."""
    make, model, mn, dt = b"GoPro\0", b"GoPro Max\0", b"GoPro\0" + hashlib.sha256(b"mn").digest() * 64, b"2024:05:01 10:00:00\0"
    ifd0, exif_ifd = 8, 8 + 2 + 3 * 12 + 4
    data = exif_ifd + 2 + 2 * 12 + 4
    d_make, d_model = data, data + len(make)
    d_mn = d_model + len(model)
    d_dt = d_mn + len(mn)
    t = b"MM\0*" + struct.pack(">I", ifd0)
    t += struct.pack(">H", 3) + struct.pack(">HHII", 0x010F, 2, len(make), d_make)
    t += struct.pack(">HHII", 0x0110, 2, len(model), d_model) + struct.pack(">HHII", 0x8769, 4, 1, exif_ifd) + b"\0" * 4
    t += struct.pack(">H", 2) + struct.pack(">HHII", 0x9003, 2, len(dt), d_dt)
    t += struct.pack(">HHII", 0x927C, 7, len(mn), d_mn) + b"\0" * 4
    return b"Exif\0\0" + t + make + model + mn + dt


def _mpf_app(size1: int, size2: int, off2: int) -> bytes:
    h = b"MM\0*" + struct.pack(">I", 8) + struct.pack(">H", 3)
    h += struct.pack(">HHI", 0xB000, 7, 4) + b"0100" + struct.pack(">HHII", 0xB001, 4, 1, 2)
    h += struct.pack(">HHII", 0xB002, 7, 32, 8 + 2 + 3 * 12 + 4) + b"\0" * 4
    h += struct.pack(">IIIHH", 0x20030000, size1, 0, 0, 0) + struct.pack(">IIIHH", 0x00010002, size2, off2, 0, 0)
    return _seg(0xE2, b"MPF\0" + h)


def _gopro_real(path, W=1024, H=512, under=1733):
    """Main JPEG: SOI, APP1 EXIF (MM, MakerNote), APP1 XMP, APP2 MPF, APP6 GoPro ~10 kB, tables, scan, EOI;
    then the preview JPEG; MPF length of image 1 declared `under` bytes short (as on the GoPro MAX)."""
    xmp = (b"http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x='adobe:ns:meta/'><rdf:RDF xmlns:rdf="
           b"'http://www.w3.org/1999/02/22-rdf-syntax-ns#'><rdf:Description xmlns:GPano='http://ns.google.com/photos/1.0/"
           b"panorama/' GPano:ProjectionType='equirectangular'/></rdf:RDF></x:xmpmeta>")
    head = _seg(0xE1, _exif_be()) + _seg(0xE1, xmp)
    app6 = _seg(0xE6, b"GoPro\0" + hashlib.sha256(b"gpmf").digest() * 320)
    body = _body(Image.effect_mandelbrot((W, H), (-2, -1.2, 1, 1.2), 60).convert("RGB"), subsampling=2)
    pv = b"\xff\xd8" + _body(Image.effect_mandelbrot((W // 8, H // 8), (-1, -1, 1, 1), 30).convert("RGB"))
    size1 = 2 + len(head) + len(_mpf_app(0, 0, 0)) + len(app6) + len(body)
    mph = 2 + len(head) + 8  # MP header: after FFE2, length, "MPF\0"
    main_ = b"\xff\xd8" + head + _mpf_app(size1 - under, len(pv), size1 - mph) + app6 + body
    path.write_bytes(main_ + pv)
    return path


def _metas(b):
    return [(m, b[s:e]) for m, s, e in nadir._header(b)[0] if nadir._is_meta(m)]


@pytest.mark.parametrize("mode", ["blur", "logo"])
def test_render_real_gopro_layout(tmp_path, mode):
    src = _gopro_real(tmp_path / "g.jpg")
    orig = src.read_bytes()
    with Image.open(src) as r:
        assert r.format == "MPO" and r.n_frames == 2
    assert len(_metas(orig)[3][1]) > 10_000 and [m for m, _ in _metas(orig)] == [0xE1, 0xE1, 0xE2, 0xE6]
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (200, 100), (200, 30, 30, 200)).save(logo)
    out = nadir.render(src, mode, 25, logo)
    geo = nadir.Geo(1024, 512, nadir._band_deg(mode, 25), 16)
    assert _crop(out, 1024, geo.Y0, tmp_path) == _crop(orig, 1024, geo.Y0, tmp_path)
    a, b = _metas(out), _metas(orig)
    assert [x == y for x, y in zip(a, b)] == [True, True, False, True] and len(a) == 4  # only the MPF index changes
    assert nadir.meta_diff(out, orig) is None
    end = nadir._jpeg_end(orig)
    en = nadir._mpf_entries(out, nadir._mpf(out))
    assert en[0][1] == len(out) - len(orig) + end and out.endswith(orig[end:]) and _second(out) == _second(orig)
    p = tmp_path / "out.jpg"
    p.write_bytes(out)
    with Image.open(p) as r:
        assert r.format == "MPO" and r.n_frames == 2
    assert set(_validate(p)) <= set(_validate(src))


def test_render_does_not_depend_on_jpegtran_markers(tmp_path, monkeypatch):
    """jpegtran reorders, drops or adds APP segments: the header is rebuilt from the source all the same."""
    src = _gopro_real(tmp_path / "g.jpg")
    ref = nadir.render(src, "blur", 25)
    run = nadir._run

    def shuffled(cmd):
        b = run(cmd)
        segs, sos = nadir._header(b)
        tables = [b[s:e] for m, s, e in segs if not nadir._is_meta(m)]
        bogus = [_seg(0xE0, b"JFIF\0\1\1\0\0\1\0\1\0\0"), _seg(0xEE, b"Adobe\0\144\0\0\0\0\1")]
        return b"\xff\xd8" + tables[0] + bogus[1] + b"".join(tables[1:]) + bogus[0] + b[sos:]

    monkeypatch.setattr(nadir, "_run", shuffled)
    assert nadir.render(src, "blur", 25) == ref


def test_render_refuses_other_tables_and_names_the_changed_segment(tmp_path, monkeypatch):
    src = _gopro_real(tmp_path / "g.jpg")
    orig = src.read_bytes()
    out = nadir.render(src, "blur", 25)
    # a tag lost / changed: the message gives the segment (marker, rank, position, sizes), not its contents
    segs = nadir._header(out)[0]
    m, s, e = [x for x in segs if x[0] == 0xE6][0]
    msg = nadir.meta_diff(out[:s] + out[e:], orig)
    assert msg.startswith("APP6 n°4 @") and "→ -" in msg and str(e - s) in msg
    m, s, e = [x for x in segs if x[0] == 0xE1][0]
    msg = nadir.meta_diff(out[:s + 20] + b"\0" + out[s + 21 :], orig)
    assert msg.startswith("APP1 n°1 @2 : APP1 ") and "43.6" not in msg
    # jpegtran with other quantization tables: clear error
    run = nadir._run

    def requant(cmd):
        b = bytearray(run(cmd))
        i = b.index(b"\xff\xdb") + 5
        b[i] = b[i] ^ 1
        return bytes(b)

    monkeypatch.setattr(nadir, "_run", lambda cmd: requant(cmd) if "-drop" in cmd else run(cmd))
    with pytest.raises(nadir.NadirError, match="tables de quantification"):
        nadir.render(src, "blur", 25)


@pytest.mark.parametrize("mode", ["blur", "logo"])
def test_render_real_gopro_max_photo(tmp_path, mode):
    """Real GoPro MAX file (5760 × 2880 MPO): jpegtran adds a JFIF APP0 to it; the rebuilt header does not."""
    src = Path(__file__).parent / "data" / "gopromax.JPG"
    orig = src.read_bytes()
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (200, 100), (200, 30, 30, 200)).save(logo)
    out = nadir.render(src, mode, 25, logo)
    geo = nadir.Geo(5760, 2880, nadir._band_deg(mode, 25), 16)
    assert _crop(out, 5760, geo.Y0, tmp_path) == _crop(orig, 5760, geo.Y0, tmp_path)
    a, b = _metas(out), _metas(orig)
    assert [m for m, _ in a] == [0xE1, 0xE1, 0xE2, 0xE6] and [x == y for x, y in zip(a, b)] == [True, True, False, True]
    assert nadir.meta_diff(out, orig) is None and _second(out) == _second(orig)
    end = nadir._jpeg_end(orig)
    assert nadir._mpf_entries(out, nadir._mpf(out))[0][1] == len(out) - len(orig) + end and out.endswith(orig[end:])
    p = tmp_path / "out.jpg"
    p.write_bytes(out)
    with Image.open(p) as r:
        assert r.format == "MPO" and r.n_frames == 2
    assert set(_validate(p)) <= set(_validate(src))


def _arrow(path):
    """Opaque red square on the upper half of a transparent canvas: its direction is visible."""
    im = Image.new("RGBA", (200, 200), (0, 0, 0, 0))
    im.paste((255, 0, 0, 255), (70, 0, 130, 90))
    im.save(path)
    return path


def _red_centre(jpeg, size=25):
    """Mean position (du right, dv down) of the red pixels on the view looking down."""
    geo = nadir.Geo(5760, 2880, nadir._band_deg("logo", size), 16)
    band = np.asarray(Image.open(io.BytesIO(jpeg)).convert("RGB"), np.float32)[geo.Y0 :]
    az = geo.band_to_az(band)
    red = (az[..., 0] > 180) & (az[..., 1] < 70) & (az[..., 2] < 70)
    ys, xs = np.nonzero(red)
    return (xs.mean() - geo.c) / geo.s, (ys.mean() - geo.c) / geo.s


def test_export_rotated_logo_on_a_real_photo(tmp_path):
    """Logo turned 90° clockwise, seen from above: what was at the top is now on the right."""
    src = Path(__file__).parent / "data" / "gopromax.JPG"
    logo = _arrow(tmp_path / "logo.png")
    du, dv = _red_centre(nadir.render(src, "logo", 25, logo))
    assert dv < -8 and abs(du) < 2
    out = nadir.render(src, "logo", 25, logo, rotation=90)
    du, dv = _red_centre(out)
    assert du > 8 and abs(dv) < 2
    geo = nadir.Geo(5760, 2880, nadir._band_deg("logo", 25), 16)
    assert _crop(out, 5760, geo.Y0, tmp_path) == _crop(src.read_bytes(), 5760, geo.Y0, tmp_path)


def test_former_576_mask_keeps_its_zone(tmp_path):
    old = Image.new("L", (576, 576), 0)
    old.paste(255, (300, 280, 340, 330))
    old.save(tmp_path / "old.png")
    m = nadir.load_mask(tmp_path / "old.png")
    assert m.shape == (672, 672) and np.array_equal(m[48:-48, 48:-48] * 255, np.asarray(old, np.float32)) and m.sum() == 40 * 50
    buf = io.BytesIO()
    old.save(buf, "PNG")
    assert np.array_equal(np.asarray(Image.open(io.BytesIO(nadir.png_mask(buf.getvalue())))) / 255, m)


@pytest.mark.parametrize("mode,rotation", [("blur", 0), ("logo", 45), ("mask", 0)])
def test_render_and_preview_at_the_largest_size(tmp_path, mode, rotation):
    src = Path(__file__).parent / "data" / "gopromax.JPG"
    logo, mask = tmp_path / "logo.png", None
    Image.new("RGBA", (200, 200), (200, 30, 30, 255)).save(logo)
    if mode == "mask":
        mode, mask = "blur", tmp_path / "m.png"
        nadir.save_mask(_mask_png([(0, 0, 75, 75)]), mask)
    out = nadir.render(src, mode, 75, logo, mask, rotation=rotation)
    band = nadir.mask_band_deg(nadir.load_mask(mask)) if mask else nadir._band_deg(mode, 75)
    geo = nadir.Geo(5760, 2880, band, 16)
    assert _crop(out, 5760, geo.Y0, tmp_path) == _crop(src.read_bytes(), 5760, geo.Y0, tmp_path)
    shape = "mask" if mask else "disc"
    assert Image.open(io.BytesIO(nadir.preview(src, mode, 75, logo, shape=shape, mask_file=mask, rotation=rotation))).size == (360, 360)


def test_concurrent_first_projects(tmp_path, monkeypatch):
    """The default profile is created by whichever request comes first: none may fail."""
    from concurrent.futures import ThreadPoolExecutor

    for i in range(20):
        monkeypatch.setattr(config, "DATA_DIR", tmp_path / str(i))
        with ThreadPoolExecutor(8) as pool:
            assert len(list(pool.map(lambda _: nadir.profile_settings("default"), range(8)))) == 8

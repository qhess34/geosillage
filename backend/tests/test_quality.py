"""Points to check before publishing: reported, never acted on."""

from app import db

from .test_import import wait_jobs

from .test_positions_sources import project, rows  # noqa: F401  (fixture)


def _set(pid, sql, params):
    with db.open_project(pid) as conn:
        conn.executemany(sql, params)


def _clean(pid):
    """Neutral starting point: no DOP, no manual heading (the samples carry real values)."""
    _set(pid, "UPDATE photo SET gps_dop=NULL, heading_manual=NULL WHERE id=?", [(r["id"],) for r in rows_of(pid)])


def rows_of(pid):
    with db.open_project(pid) as conn:
        return [dict(r) for r in conn.execute("SELECT id, idx, lat_orig, lon_orig, flags FROM photo WHERE excluded=0 ORDER BY idx")]


def test_stop_spacing_dop_and_heading_reported(project):  # noqa: F811
    client, pid, _, seqs = project
    _clean(pid)
    base = client.get(f"/api/projects/{pid}/quality").json()
    ps = [r for r in rows_of(pid) if not r["flags"] & (db.GPS_JUMP | db.GAP_BEFORE | db.NO_GPS | db.INVALID_COORD)]
    a, b = ps[20], ps[21]
    # a stop: 4 photos at the position of the first one
    stop = [p for p in ps if 30 <= p["idx"] <= 33]
    assert len(stop) == 4
    _set(pid, "UPDATE photo SET lat=?, lon=?, pos_method='manual' WHERE id=?", [(stop[0]["lat_orig"], stop[0]["lon_orig"] + 1e-6 * i, p["id"]) for i, p in enumerate(stop)])
    # imprecise GPS on two consecutive photos, a manual heading opposite to the computed one
    _set(pid, "UPDATE photo SET gps_dop=? WHERE id=?", [(8.5, a["id"]), (6.0, b["id"])])
    with db.open_project(pid) as conn:
        auto = conn.execute("SELECT heading_auto FROM photo WHERE id=?", (ps[40]["id"],)).fetchone()[0]
    _set(pid, "UPDATE photo SET heading_manual=? WHERE id=?", [((auto + 170) % 360, ps[40]["id"])])

    got = client.get(f"/api/projects/{pid}/quality").json()
    new = [i for i in got if i not in base]
    kinds = {i["kind"]: i for i in new}
    assert kinds["stop"]["start_idx"] == 30 and kinds["stop"]["end_idx"] == 33 and kinds["stop"]["count"] == 4
    assert kinds["gps_dop"]["count"] == 2 and "8.5" in kinds["gps_dop"]["detail"]
    assert kinds["heading"]["start_idx"] == ps[40]["idx"] and "170°" in kinds["heading"]["detail"]
    # moving a photo far away from its neighbours: long spacing reported
    far = ps[60]
    _set(pid, "UPDATE photo SET lat=?, lon=?, pos_method='manual' WHERE id=?", [(far["lat_orig"] + 0.0005, far["lon_orig"], far["id"])])
    sp = [i for i in client.get(f"/api/projects/{pid}/quality").json() if i["kind"] == "spacing" and i not in base]
    around = [i for i in sp if far["idx"] in (i["start_idx"], i["end_idx"])]
    assert len(around) == 2 and all(i["meters"] > 25 for i in around)  # from the previous one, to the next one
    # nothing was changed: no photo excluded, the stop is only reported
    assert all(not r["excluded"] for r in rows(client, pid) if 30 <= r["idx"] <= 33)


def test_excluded_photos_are_ignored(project):  # noqa: F811
    client, pid, _, _ = project
    _clean(pid)
    ps = [r for r in rows_of(pid) if not r["flags"]]
    _set(pid, "UPDATE photo SET gps_dop=9 WHERE id=?", [(ps[10]["id"],)])
    assert any(i["kind"] == "gps_dop" for i in client.get(f"/api/projects/{pid}/quality").json())
    client.post(f"/api/projects/{pid}/photos/exclude", json={"photo_ids": [ps[10]["id"]], "excluded": True})
    assert not any(i["kind"] == "gps_dop" for i in client.get(f"/api/projects/{pid}/quality").json())


def test_hole_left_by_excluded_photos_is_not_a_spacing(project):  # noqa: F811
    client, pid, _, _ = project
    _clean(pid)
    ps = [r for r in rows_of(pid) if not r["flags"]]
    ids = [p["id"] for p in ps[100:130]]  # about 30 photos: far more than 25 m
    client.post(f"/api/projects/{pid}/photos/exclude", json={"photo_ids": ids, "excluded": True})
    sp = [i for i in client.get(f"/api/projects/{pid}/quality").json() if i["kind"] == "spacing"]
    assert not any(i["start_idx"] < ps[115]["idx"] < i["end_idx"] for i in sp)


def test_heading_to_check_can_be_ignored_until_changed(project, tmp_path):  # noqa: F811
    """GPS lost: the computed heading is wrong, the manual one right. « Ignorer » hides the point while the manual
    heading stays the same."""
    client, pid, _, _ = project
    _clean(pid)
    ps = [r for r in rows_of(pid) if not r["flags"]]
    target = ps[40]["id"]
    with db.open_project(pid) as conn:
        auto = conn.execute("SELECT heading_auto FROM photo WHERE id=?", (target,)).fetchone()[0]
    client.put(f"/api/projects/{pid}/photos/{target}/heading", json={"value": (auto + 170) % 360})
    heading = lambda: [i for i in client.get(f"/api/projects/{pid}/quality").json() if i["kind"] == "heading"]  # noqa: E731
    assert len(heading()) == 1
    client.post(f"/api/projects/{pid}/export", json={"out_dir": str(tmp_path / "out")})
    wait_jobs(client, pid)
    r = client.post(f"/api/projects/{pid}/quality/ignore-headings", json={"photo_ids": [target]}).json()
    assert r["changed"] == 1 and not [i for i in r["issues"] if i["kind"] == "heading"] and not heading()
    assert r["undo"]["undo"] == "Cap gardé"
    client.post(f"/api/projects/{pid}/undo")  # Ctrl+Z: reported again
    assert len(heading()) == 1
    client.post(f"/api/projects/{pid}/redo")
    assert not heading()
    # keeping a heading does not change what is exported: no sequence becomes « à réexporter » because of it
    assert not any(s["needs_export"] for s in client.get(f"/api/projects/{pid}/sequences").json()["sequences"])
    client.put(f"/api/projects/{pid}/photos/{target}/heading", json={"value": (auto + 160) % 360})  # changed: back
    assert len(heading()) == 1
    client.post(f"/api/projects/{pid}/quality/ignore-headings", json={"photo_ids": [target]})
    client.post(f"/api/projects/{pid}/quality/ignore-headings", json={"photo_ids": [target], "ignore": False})
    assert len(heading()) == 1


def test_thresholds_are_project_settings(project):  # noqa: F811
    """Points to check use the project settings: a stricter stop distance finds more stops, a looser one fewer."""
    client, pid, _, _ = project
    _clean(pid)
    ps = [r for r in rows_of(pid) if not r["flags"]]
    stop = [p for p in ps if 30 <= p["idx"] <= 33]
    _set(pid, "UPDATE photo SET lat=?, lon=?, pos_method='manual' WHERE id=?", [(stop[0]["lat_orig"], stop[0]["lon_orig"] + 3e-5 * i, p["id"]) for i, p in enumerate(stop)])
    stops = lambda: [i for i in client.get(f"/api/projects/{pid}/quality").json() if i["kind"] == "stop"]  # noqa: E731
    assert not [i for i in stops() if i["start_idx"] == 30]  # 2.4 m apart: not a stop with the default 2 m
    assert client.patch(f"/api/projects/{pid}", json={"settings": {"stop_m": 3}}).status_code == 200
    assert [i for i in stops() if i["start_idx"] == 30 and i["count"] == 4]
    client.patch(f"/api/projects/{pid}", json={"settings": {"stop_min": 5}})
    assert not [i for i in stops() if i["start_idx"] == 30]  # 4 photos < 5
    assert client.get(f"/api/projects/{pid}").json()["settings"]["stop_min"] == 5
    r = client.patch(f"/api/projects/{pid}", json={"settings": {"stop_min": 1, "dop_max": 99, "spacing_m": "loin", "heading_diff": 200}})
    assert r.status_code == 422
    msg = r.json()["detail"]
    assert "Input should" not in msg and "stop_min" not in msg  # in French, with the user's names
    assert "nombre de photos d'un arrêt : au moins 2" in msg and "précision GPS (DOP) : au plus 50" in msg and "grand écart (m) : nombre attendu" in msg
    assert "écart de cap (°) : au plus 180" in msg and "180.0" not in msg


def test_ignored_alerts_are_stored_listed_and_undoable(project):  # noqa: F811
    """Ignored alerts (keys built by the interface) are kept in the project, journaled, and the headings kept by the
    user can be listed again with ?ignored=1."""
    client, pid, _, _ = project
    _clean(pid)
    url = f"/api/projects/{pid}/quality/ignored"
    assert client.get(url).json() == {"keys": []}
    r = client.post(url, json={"keys": ["spacing:1-2-2", "stop:3-9-7"]}).json()
    assert r["keys"] == ["spacing:1-2-2", "stop:3-9-7"] and r["undo"]["undo"] == "Alerte ignorée"
    client.post(url, json={"keys": ["spacing:1-2-2"]})  # twice: once
    assert client.get(url).json()["keys"] == ["spacing:1-2-2", "stop:3-9-7"]
    assert client.post(url, json={"keys": ["spacing:1-2-2"], "ignore": False}).json()["keys"] == ["stop:3-9-7"]
    client.post(f"/api/projects/{pid}/undo")  # Ctrl+Z: ignored again
    assert client.get(url).json()["keys"] == ["spacing:1-2-2", "stop:3-9-7"]
    client.post(f"/api/projects/{pid}/undo")
    client.post(f"/api/projects/{pid}/undo")
    assert client.get(url).json()["keys"] == []
    # a kept heading is listed apart, not among the points to check
    ps = [r for r in rows_of(pid) if not r["flags"]]
    target = ps[40]["id"]
    with db.open_project(pid) as conn:
        auto = conn.execute("SELECT heading_auto FROM photo WHERE id=?", (target,)).fetchone()[0]
    client.put(f"/api/projects/{pid}/photos/{target}/heading", json={"value": (auto + 170) % 360})
    client.post(f"/api/projects/{pid}/quality/ignore-headings", json={"photo_ids": [target]})
    q = f"/api/projects/{pid}/quality"
    assert not [i for i in client.get(q).json() if i["kind"] == "heading"]
    kept = [i for i in client.get(q, params={"ignored": 1}).json() if i["kind"] == "heading"]
    assert len(kept) == 1 and kept[0]["ignored"] is True


def test_ignoring_alerts_does_not_mark_sequences_modified(project):  # noqa: F811
    """Ignored alerts change nothing that is exported: sequences stay as they were (undo / redo included), unlike
    the heading source."""
    client, pid, _, _ = project

    def stamps():
        with db.open_project(pid) as conn:
            return conn.execute("SELECT id, modified_at FROM sequence ORDER BY id").fetchall()

    before = [tuple(r) for r in stamps()]
    assert before
    url = f"/api/projects/{pid}/quality/ignored"
    client.post(url, json={"keys": ["stop:1-2-3"]})
    client.post(f"/api/projects/{pid}/undo")
    client.post(f"/api/projects/{pid}/redo")
    assert [tuple(r) for r in stamps()] == before
    client.put(f"/api/projects/{pid}/headings/source", json={"source": "device"})
    assert [tuple(r) for r in stamps()] != before


def test_ignore_thousands_of_alerts_at_once(project):  # noqa: F811
    """More than 5000 alerts ignored in one request (long ride): no 422, keys kept whole, fast; heading ids by chunks."""
    import time

    client, pid, _, _ = project
    _clean(pid)
    url = f"/api/projects/{pid}/quality/ignored"
    keys = [f"spacing:{100000 + i}-{200000 + i}-{i % 7 + 2}" for i in range(6000)]
    t0 = time.time()
    r = client.post(url, json={"keys": keys})
    assert r.status_code == 200, r.text
    dt = time.time() - t0
    print(f"ignore 6000 keys: {dt:.2f}s")
    assert dt < 5
    assert client.get(url).json()["keys"] == keys
    long = "stop:" + "1" * 300  # never truncated by the server
    assert client.post(url, json={"keys": [long]}).json()["keys"][-1] == long
    assert len(client.post(url, json={"keys": keys, "ignore": False}).json()["keys"]) == 1
    ids = list(range(1, 6001))
    assert client.post(f"/api/projects/{pid}/quality/ignore-headings", json={"photo_ids": ids}).status_code == 200

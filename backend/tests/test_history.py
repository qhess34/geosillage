from .test_export import project  # noqa: F401  (fixture)


def _excluded(client, pid):
    d = client.get(f"/api/projects/{pid}/photos").json()
    f = d["fields"]
    return any(r[f.index("excluded")] for r in d["rows"] if r[f.index("idx")] in (2, 3))


def _three_ops(client, pid):
    base = f"/api/projects/{pid}"
    s = client.post(f"{base}/sequences", json={"start_idx": 0, "end_idx": 9}).json()["sequences"][0]
    client.post(f"{base}/photos/exclude", json={"start_idx": 2, "end_idx": 3})
    client.patch(f"{base}/sequences/{s['id']}", json={"name": "Renommée"})
    ops = client.get(f"{base}/history").json()["ops"]
    return s, ops


def test_history_summary_and_revert_redo(project):  # noqa: F811
    client, pid = project
    base = f"/api/projects/{pid}"
    s, ops = _three_ops(client, pid)
    assert len(ops) >= 3 and ops[0]["undone"] == 0
    assert client.get(f"{base}/history").json()["max_ops"] == 200
    by_label = {o["label"]: o for o in ops}
    assert "séquence(s) créée(s)".split()[0] in by_label["Création de séquence"]["summary"]
    assert "exclusion" in next(o for o in ops if o["label"].startswith("Exclusion"))["summary"]

    # back to right after the creation: exclusion and rename undone
    r = client.post(f"{base}/history/revert", json={"op_id": by_label["Création de séquence"]["id"]})
    assert r.status_code == 200 and r.json()["n"] == 2 and r.json()["action"] == "undo"
    ops2 = client.get(f"{base}/history").json()["ops"]
    assert [o["undone"] for o in ops2][:2] == [1, 1] and len(ops2) == len(ops)  # journal kept
    assert not _excluded(client, pid)

    # forward again up to the exclusion only
    excl = next(o for o in ops2 if o["label"].startswith("Exclusion"))
    r = client.post(f"{base}/history/revert", json={"op_id": excl["id"]})
    assert r.json()["n"] == 1 and r.json()["action"] == "redo"
    assert r.json()["undo"]["redo"] == "Renommage de séquence"
    assert _excluded(client, pid)


def test_history_revert_unknown_id(project):  # noqa: F811
    client, pid = project
    r = client.post(f"/api/projects/{pid}/history/revert", json={"op_id": 99999})
    assert r.status_code == 404

"""Generic undo/redo for user edits.

An operation runs inside `undoable(conn, label)`. The editable photo columns and the sequence table are
captured before and after; only the photo rows that changed are journaled, so a 10 000-photo project stays
cheap. Undo writes the "before" values back, redo the "after" values. Derived data (computed headings) is
recomputed by the caller after undo/redo.
"""

import json
import time
from contextlib import contextmanager

from . import db, i18n

# new columns go at the end: operations journaled before they existed only restore the columns they knew
PHOTO_COLS = ["sequence_id", "rank", "heading_manual", "lat", "lon", "pos_method", "time_offset", "excluded", "yaw_offset", "heading_offset", "heading_kept"]
SEQ_COLS = ["id", "name", "heading_offset", "created_at", "modified_at"]
# project-wide choices journaled with the edits (meta keys; absent = default)
META_KEYS = ["heading_source", "ignored_issues"]
# the nadir part of meta "settings", journaled apart so that undo leaves the other settings alone
NADIR_KEY = "nadir_settings"
# meta keys that change what is exported (the others, e.g. ignored alerts, do not mark sequences « à réexporter »)
EXPORT_META = {"heading_source"}


def _export_meta_changed(before: dict, after: dict) -> bool:
    return any(before.get(k) != after.get(k) for k in EXPORT_META)
MAX_OPS = 200


class NothingToDo(Exception):
    pass


def _photos(conn) -> dict[int, tuple]:
    rows = conn.execute(f"SELECT id, {', '.join(PHOTO_COLS)} FROM photo").fetchall()
    return {r[0]: tuple(r[1:]) for r in rows}


def _meta(conn) -> dict:
    settings = db.get_meta(conn, "settings", {}) or {}
    return {**{k: db.get_meta(conn, k) for k in META_KEYS}, NADIR_KEY: {k: v for k, v in settings.items() if k.startswith("nadir_")}}


def _sequences(conn) -> list[list]:
    return [list(r) for r in conn.execute(f"SELECT {', '.join(SEQ_COLS)} FROM sequence ORDER BY id")]


@contextmanager
def undoable(conn, label: str):
    """Run the block in a transaction and journal its changes. Yields nothing."""
    with db.transaction(conn):
        before_p, before_s, before_m = _photos(conn), _sequences(conn), _meta(conn)
        yield
        after_p, after_s, after_m = _photos(conn), _sequences(conn), _meta(conn)
        changed = [i for i, v in after_p.items() if before_p.get(i) != v]
        if not changed and before_s == after_s and before_m == after_m:
            return
        data = {
            "photos": [[i, before_p[i], after_p[i]] for i in changed],
            "seq_before": before_s,
            "seq_after": after_s,
        }
        if before_m != after_m:
            keys = [k for k in after_m if before_m[k] != after_m[k]]  # only what this operation changed
            data.update(meta_before={k: before_m[k] for k in keys}, meta_after={k: after_m[k] for k in keys})
            if _export_meta_changed(before_m, after_m):
                touch_all(conn)  # e.g. the heading source: every heading may change
        touch(conn, affected_sequences(data))
        conn.execute("DELETE FROM op_log WHERE undone = 1")  # a new edit clears the redo stack
        conn.execute("INSERT INTO op_log(ts, label, data) VALUES(?, ?, ?)", (time.time(), label, json.dumps(data)))
        conn.execute(
            "DELETE FROM op_log WHERE id NOT IN (SELECT id FROM op_log ORDER BY id DESC LIMIT ?)", (MAX_OPS,)
        )


# columns that do not change what is exported (a sequence is not marked « à réexporter » for them)
NOT_EXPORTED = {PHOTO_COLS.index("heading_kept")}


def affected_sequences(data: dict) -> set[int]:
    """Sequences whose content an operation changed (photos leaving / joining / edited, or the sequence row)."""
    k = PHOTO_COLS.index("sequence_id")
    exported = lambda row: [v for i, v in enumerate(row) if i not in NOT_EXPORTED]  # noqa: E731
    ids = {v for _, b, a in data["photos"] if exported(b) != exported(a) for v in (b[k], a[k]) if v is not None}
    before = {s[0]: s[:4] for s in data["seq_before"]}
    ids |= {s[0] for s in data["seq_after"] if before.get(s[0]) != s[:4]}
    return ids


def touch(conn, sequence_ids) -> None:
    """Mark sequences as modified now (they need to be exported again)."""
    ids = list(sequence_ids)
    if ids:
        conn.execute(f"UPDATE sequence SET modified_at=? WHERE id IN ({','.join('?' * len(ids))})", (time.time(), *ids))


def touch_all(conn) -> None:
    conn.execute("UPDATE sequence SET modified_at=?", (time.time(),))


def _apply(conn, data: dict, side: str) -> None:
    k = 1 if side == "before" else 2
    for row in data["photos"]:
        cols = PHOTO_COLS[: len(row[k])]
        conn.execute(f"UPDATE photo SET {', '.join(f'{c}=?' for c in cols)} WHERE id=?", (*row[k], row[0]))
    seqs = data["seq_before" if side == "before" else "seq_after"]
    conn.execute("DELETE FROM sequence")
    conn.executemany(f"INSERT INTO sequence({', '.join(SEQ_COLS)}) VALUES({', '.join('?' * len(SEQ_COLS))})", [(*s, None)[: len(SEQ_COLS)] for s in seqs])
    meta = data.get(f"meta_{side}")
    if meta is not None:
        for key, v in meta.items():
            if key == NADIR_KEY:
                other = {k: x for k, x in (db.get_meta(conn, "settings", {}) or {}).items() if not k.startswith("nadir_")}
                db.set_meta(conn, "settings", {**other, **v})
            elif v is None:
                conn.execute("DELETE FROM meta WHERE key=?", (key,))
            else:
                db.set_meta(conn, key, v)
        if _export_meta_changed(data.get("meta_before") or {}, data.get("meta_after") or {}):
            touch_all(conn)
    touch(conn, affected_sequences(data))  # undone / redone content differs from what may have been exported


def _undo_one(conn) -> tuple[int, str]:
    row = conn.execute("SELECT id, label, data FROM op_log WHERE undone = 0 ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        raise NothingToDo()
    _apply(conn, json.loads(row["data"]), "before")
    conn.execute("UPDATE op_log SET undone = 1 WHERE id=?", (row["id"],))
    return row["id"], row["label"]


def _redo_one(conn) -> tuple[int, str]:
    row = conn.execute("SELECT id, label, data FROM op_log WHERE undone = 1 ORDER BY id ASC LIMIT 1").fetchone()
    if not row:
        raise NothingToDo()
    _apply(conn, json.loads(row["data"]), "after")
    conn.execute("UPDATE op_log SET undone = 0 WHERE id=?", (row["id"],))
    return row["id"], row["label"]


def undo(conn) -> str:
    with db.transaction(conn):
        return i18n.tr(_undo_one(conn)[1])


def redo(conn) -> str:
    with db.transaction(conn):
        return i18n.tr(_redo_one(conn)[1])


class UnknownOp(Exception):
    pass


def revert_to(conn, op_id: int) -> dict:
    """Go back to the state right after operation `op_id`, in one transaction: undo the more recent operations, or
    (operation already undone) redo up to and including it. Nothing is removed from the journal."""
    with db.transaction(conn):
        row = conn.execute("SELECT undone FROM op_log WHERE id=?", (op_id,)).fetchone()
        if not row:
            raise UnknownOp()
        n = 0
        if row["undone"]:
            while conn.execute("SELECT 1 FROM op_log WHERE id=? AND undone=1", (op_id,)).fetchone():
                _redo_one(conn)
                n += 1
            return {"n": n, "action": "redo"}
        while conn.execute("SELECT 1 FROM op_log WHERE id>? AND undone=0", (op_id,)).fetchone():
            _undo_one(conn)
            n += 1
        return {"n": n, "action": "undo"}


def state(conn) -> dict:
    u = conn.execute("SELECT label FROM op_log WHERE undone = 0 ORDER BY id DESC LIMIT 1").fetchone()
    r = conn.execute("SELECT label FROM op_log WHERE undone = 1 ORDER BY id ASC LIMIT 1").fetchone()
    return {"undo": i18n.tr(u[0]) if u else None, "redo": i18n.tr(r[0]) if r else None}


# what each editable photo column means for the user (French; translated when read)
COL_LABELS = {
    "sequence_id": "séquence", "rank": "séquence", "heading_manual": "sens de déplacement",
    "heading_offset": "sens de déplacement", "heading_kept": "sens de déplacement conservé",
    "lat": "position", "lon": "position", "pos_method": "position", "time_offset": "retard GPS",
    "excluded": "exclusion", "yaw_offset": "orientation",
}


def summarize(data: dict) -> str:
    """Short, translated description of what an operation changed (photos, columns, sequences, settings)."""
    parts = []
    photos = data.get("photos", [])
    if photos:
        cols = []
        for _, b, a in photos:
            for i, (x, y) in enumerate(zip(b, a)):
                if x != y and COL_LABELS[PHOTO_COLS[i]] not in cols:
                    cols.append(COL_LABELS[PHOTO_COLS[i]])
        parts.append(i18n.tr(f"{len(photos)} photo(s)"))
        parts += [i18n.tr(c) for c in cols]
    ids_b = {s[0] for s in data.get("seq_before", [])}
    ids_a = {s[0] for s in data.get("seq_after", [])}
    if ids_a - ids_b:
        parts.append(i18n.tr(f"{len(ids_a - ids_b)} séquence(s) créée(s)"))
    if ids_b - ids_a:
        parts.append(i18n.tr(f"{len(ids_b - ids_a)} séquence(s) supprimée(s)"))
    if not (ids_a ^ ids_b) and data.get("seq_before") != data.get("seq_after"):
        parts.append(i18n.tr("séquences modifiées"))
    if "meta_after" in data:
        parts.append(i18n.tr("réglage du projet"))
    return " · ".join(parts)


def history(conn, limit=50) -> list[dict]:
    rows = conn.execute("SELECT id, ts, label, undone, data FROM op_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [
        {"id": r["id"], "ts": r["ts"], "undone": r["undone"], "label": i18n.tr(r["label"]), "summary": summarize(json.loads(r["data"]))}
        for r in rows
    ]

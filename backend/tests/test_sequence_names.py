import sqlite3

from app import db
from app.core import sequences


def _conn(photos):
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """CREATE TABLE sequence(id INTEGER PRIMARY KEY, name TEXT, heading_offset REAL DEFAULT 0, created_at REAL);
           CREATE TABLE photo(id INTEGER PRIMARY KEY, ts REAL, idx INTEGER, flags INTEGER DEFAULT 0,
                              excluded INTEGER DEFAULT 0, sequence_id INTEGER, rank INTEGER);"""
    )
    conn.executemany("INSERT INTO photo(id, ts, idx) VALUES(?,?,?)", [(i, t, i) for i, t in enumerate(photos)])
    return conn


def _names(conn):
    return [r[0] for r in conn.execute("SELECT name FROM sequence ORDER BY id")]


D1 = 1767225600.0  # 2026-01-01 00:00:00 (camera clock as UTC epoch)
D2 = D1 + 86400


def test_create_split_and_days(monkeypatch):
    monkeypatch.setattr(db, "EFF_FLAGS_SQL", "p.flags")
    conn = _conn([D1 + 23 * 3600 + 59 * 60 + i * 30 for i in range(4)] + [D2 + i for i in range(4)])
    sequences.create(conn, 0, 3)
    sequences.create(conn, 4, 7)
    assert _names(conn) == ["20260101_2359", "20260102_0000"]
    new = sequences.split(conn, 1, 2)  # first photo of the new sequence is 00:00:02 next day
    assert conn.execute("SELECT name FROM sequence WHERE id=?", (new,)).fetchone()[0] == "20260102_0000_2"


def test_unique_and_custom_names(monkeypatch):
    monkeypatch.setattr(db, "EFF_FLAGS_SQL", "p.flags")
    conn = _conn([D1 + i for i in range(6)])
    conn.execute("INSERT INTO sequence(name, created_at) VALUES('20260101_0000', 0)")
    sequences.create(conn, 0, 2)
    assert _names(conn)[1] == "20260101_0000_2"  # name taken: numeric suffix
    sid = sequences.create(conn, 3, 5, name="Aller")["id"]
    assert sequences.split(conn, sid, 4) and _names(conn)[-1] == "Aller (suite)"

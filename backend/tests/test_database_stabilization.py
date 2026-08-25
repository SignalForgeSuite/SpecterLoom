"""Regression coverage for the SQLite refresh write path."""

import threading
import time

from sqlalchemy import text

from app.database import build_engine, serialized_write


def test_sqlite_wal_and_busy_timeout_are_connection_configuration(database_path):
    engine = build_engine(database_path)
    with engine.connect() as connection:
        assert connection.scalar(text("PRAGMA journal_mode")) == "wal"
        assert connection.scalar(text("PRAGMA busy_timeout")) == 5000
        assert connection.scalar(text("PRAGMA foreign_keys")) == 1
    engine.dispose()


def test_write_coordinator_allows_only_one_writer_at_a_time():
    barrier = threading.Barrier(5)
    active = 0
    peak = 0
    guard = threading.Lock()

    def writer():
        nonlocal active, peak
        barrier.wait()
        with serialized_write():
            with guard:
                active += 1
                peak = max(peak, active)
            time.sleep(0.01)
            with guard:
                active -= 1

    threads = [threading.Thread(target=writer) for _ in range(5)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=1)
    assert all(not thread.is_alive() for thread in threads)
    assert peak == 1

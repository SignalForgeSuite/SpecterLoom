# Offline cache and retention boundary

USGS observations are normalized once and retained in SQLite; cache metadata is
stored on those records rather than duplicating payloads. Freshness thresholds
live in `services/freshness.py`. Feed health becomes **DEGRADED** after one or
two consecutive failures and **OFFLINE** after three; a success resets the
counter and health to **HEALTHY**. Manual refresh remains available, while the
UI prevents overlapping requests.

The retention hook accepts an operator/configuration supplied cutoff. No purge
is scheduled in this swath. A future maintenance job should apply a default
30-day transient-monitor window, monitor SQLite disk growth, and compact only
during operator-approved maintenance. Records with non-empty `case_links` are
evidence and are never removed by generic monitor cleanup.

## Future map tile boundary

`MapTileCache` will own tile keys, licensing metadata, byte quotas, expiry, and
atomic local reads. It is intentionally not implemented: the current monitor
uses a local vector grid and never claims that third-party basemap tiles are
available offline. A future tile failure must be isolated from observations,
timeline, and inspector rendering.

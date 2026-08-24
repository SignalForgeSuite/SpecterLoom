# NASA FIRMS thermal-detection source

SpecterLoom uses NASA FIRMS' official **Area API CSV** endpoint and the `VIIRS_SNPP_NRT` near-real-time product. Active-fire records are source-reported satellite thermal anomalies, not confirmed named wildfires or emergency declarations.

## Query contract

- Endpoint pattern: `https://firms.modaps.eosdis.nasa.gov/api/area/csv/{MAP_KEY}/VIIRS_SNPP_NRT/{west,south,east,north}/1`
- Window: the previous one day (the FIRMS Area API's supported `day_range=1` equivalent to a bounded recent situational-awareness window).
- Coverage: six deterministic 60-degree longitude strips spanning longitude -180 through 180 and latitude -90 through 90. No request crosses the antimeridian and adjacent boxes share only their boundary.
- Product discipline: one product, `VIIRS_SNPP_NRT`; satellite and instrument fields remain attached to every observation.
- Access: register for a FIRMS MAP_KEY and set `NASA_FIRMS_MAP_KEY`. The source remains visibly **CREDENTIALS REQUIRED** without it; the key is never persisted in evidence references.
- Provider/attribution: NASA FIRMS (Fire Information for Resource Management System). Display and derived products must credit NASA FIRMS and follow the current FIRMS data-use/citation policy.
- Terms and limits: NASA's FIRMS API transaction limits and data-use policy apply to the registered key. SpecterLoom uses at most three concurrent requests and does not claim a fixed provider quota.

FIRMS documents Area API bounding-box queries, product selection, and a day range of 1–10 days. It does not document pagination for this CSV interface, so SpecterLoom partitions only through supported bounding boxes rather than inventing paging parameters. See the [official Area API documentation](https://firms.modaps.eosdis.nasa.gov/api/area/) and [NASA Earthdata FIRMS overview](https://www.earthdata.nasa.gov/data/tools/firms).

## Safety, aggregation, and persistence

Every response retains the 8 MiB configured byte ceiling and a 5,000-record per-chunk ceiling. A chunk that exceeds either ceiling is divided into four geographic children, to a fixed maximum depth of three. This bounds retries and prevents an infinite subdivision loop. A terminal oversized child is recorded as failed instead of weakening the safety limit.

Successful chunks are normalized once and merged into one logical source result. A deterministic SHA-256 identity uses satellite, instrument, detection timestamp, latitude, and longitude, so observations repeated on chunk boundaries upsert as one `EventObservation`. Brightness, `bright_t31`, FRP, scan, track, day/night, product, satellite, instrument, and source-defined confidence remain separate.

All intended current chunks succeeding produces **HEALTHY**. Some succeeding and some failing persists the fresh observations and produces **DEGRADED / PARTIAL COVERAGE**, including successful and failed chunk counts in source health. No successful current chunk raises a refresh failure, marks live FIRMS **OFFLINE**, and preserves prior records with cache state **AVAILABLE**. This repository models live source health and cache availability as separate fields. Credentials errors remain explicit. Only observations returned by the current successful chunks are marked current; untouched history stays cached and observation timestamps continue to drive freshness.

FIRMS warns that its data is not for tactical local decision-making. Latency, cloud/smoke, sensor coverage, false positives, and non-wildfire heat sources remain known limitations.

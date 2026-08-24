# NASA FIRMS thermal-detection source

SpecterLoom uses NASA FIRMS' official **Area API CSV** endpoint, dataset `VIIRS_SNPP_NRT`, with a fixed global previous-one-day query. The adapter accepts point detections only; FIRMS active-fire products are satellite thermal anomalies, not confirmed named wildfires or emergency declarations.

## Access and attribution

- Endpoint pattern: `https://firms.modaps.eosdis.nasa.gov/api/area/csv/{MAP_KEY}/VIIRS_SNPP_NRT/world/1`
- Access: register for a FIRMS MAP_KEY and set `NASA_FIRMS_MAP_KEY`. The source remains visibly **CREDENTIALS REQUIRED** without it; the key is never persisted in evidence references.
- Provider/attribution: NASA FIRMS (Fire Information for Resource Management System). Display and derived products must credit NASA FIRMS and follow the current FIRMS data-use/citation policy.
- Terms and limits: NASA's FIRMS API transaction limits and data-use policy apply to the registered key. SpecterLoom does not claim a fixed provider quota because NASA may change it; check the official API documentation for the registered account.
- Operational warning: FIRMS states its data is not for tactical local decision-making. Latency, cloud/smoke, sensor coverage, false positives, and non-wildfire heat sources are known limitations.

## Scope and persistence

The adapter requests one recent day and accepts at most 5,000 rows per refresh, reporting that scope and limit in every observation. It validates coordinates, UTC acquisition date/time, numeric measurements, string lengths, endpoint host, response size, redirects, and timeouts. A deterministic SHA-256 canonical ID uses satellite, instrument, timestamp, latitude, and longitude because the CSV product has no explicit observation ID.

Brightness, `bright_t31`, FRP, scan, track, day/night, and source-defined confidence remain separate. Source-defined categorical confidence is retained in properties and is not converted into the normalized numeric confidence field. Refreshes upsert canonical IDs. Failed refreshes preserve cached observations and independently degrade/offline the FIRMS source.

FIRMS source details: <https://firms.modaps.eosdis.nasa.gov/api/area/> and <https://www.earthdata.nasa.gov/data/tools/firms>.

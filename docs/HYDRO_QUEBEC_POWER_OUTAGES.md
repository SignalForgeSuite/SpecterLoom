# Hydro-Québec power-outage source

## Selection and coverage truth

SpecterLoom's first infrastructure-impact source is Hydro-Québec's official **Interruptions de service** open-data JSON feed. Its owner is Hydro-Québec and its geographic scope is **Québec / Hydro-Québec service territory**. It is not a Canadian or global outage layer. A place named by the source but lacking coordinates or geometry remains geometry-less and appears only in the timeline and inspector.

Access uses Hydro-Québec's versioned current-data flow: an unauthenticated HTTPS GET to `https://pannes.hydroquebec.com/pannes/donnees/v3_0/bisversion.json`, strict validation of its version identifier, then a GET to `bismarkers{VERSION}.json` in the same directory. No API key is required. A static `open_data/interruptions.json` URL is not used. Hydro-Québec's open-data/source terms govern use. The adapter deliberately does not claim a standard open-source license or unrestricted commercial reuse. Operators must review the current publisher terms before redistribution or commercial deployment. Attribution shown by the application is “Source: Hydro-Québec, Interruptions de service (open data).” No numeric rate limit is published in the feed metadata known to this implementation, so refresh is designed around a conservative 15-minute interval and manual refresh rather than component-level polling.

## Pipeline and truth semantics

One backend pipeline performs fetch → size/JSON validation → normalization → stable-ID deduplication → SQLite upsert → shared Monitor state. Publisher IDs are used where available. If absent, the deterministic identity is SHA-256 over provider, source area, and source start time—never a fabricated coordinate. Customer counts are retained as `customers_affected` and `customers_served`; `percent_affected` is calculated only when served is present and non-zero. The unit remains **customers**, not people, households, meters, or population.

Current-feed records normalize to `POWER_OUTAGE` / `ACTIVE`. A previously persisted ID absent from a successful current snapshot becomes `RESTORED`; its evidence and case provenance remain. A failed fetch does not resolve anything: cached observations remain, source health degrades independently, cache state becomes `AVAILABLE`, and freshness becomes `OFFLINE_CACHE`. Cached/restored records are excluded from the default active layer.

The adapter preserves provider, affected area, start/update/restoration times when supplied, impact values, source status, coverage, raw evidence reference, and evidence hash. Cause is `null` unless explicitly provided; SpecterLoom performs no proximity-based or causal inference.

## Geography and visualization

Only publisher-supplied valid coordinate pairs become GeoJSON points. Text areas do not receive centroids. Consequently geometry-less records remain available in shared filters, timeline, inspector, provenance, and Add To Case, but are not placed on the 2D map, Earth globe, or the current coordinate-based Abstract 3D view. Future polygon support can use the existing normalized GeoJSON field without changing outage identity.

## Known limits

- Coverage is one utility territory, not national.
- The current feed may omit customers served, exact start, restoration estimate, and geometry at some aggregation levels; missing means unknown.
- The public feed is current-state oriented rather than a publisher-provided historical archive; local lifecycle history starts when SpecterLoom first observes a record.
- Published terms and endpoint schema can change. Re-verify them before production/commercial deployment.

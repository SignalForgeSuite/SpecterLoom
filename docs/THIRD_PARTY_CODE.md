# Third-party code provenance

## God's Eye View runtime architecture study

- **Upstream repository:** `bilawalsidhu/gods-eye-view`
- **License:** MIT is asserted by the upstream repository metadata supplied for this work, but the upstream checkout and web endpoints were unavailable in the build environment on 2026-08-26. No upstream source text, media, branding, imagery, datasets, or assets were copied.
- **Upstream file / commit / copyright:** Not recorded because source inspection could not be completed. This is an explicit provenance gate: no component is represented as an upstream port until these fields can be verified against a reachable immutable commit.
- **SpecterLoom destinations:** `frontend/src/monitor/renderGovernor.ts`, `frontend/src/monitor/overlayAllocation.ts`, and `frontend/src/monitor/WorldOverlayHost.tsx`.
- **Method:** Clean-room reimplementation from the behavior requirements in the SpecterLoom build specification. The implementation uses no upstream code.

Before any future code-level adaptation, record the immutable upstream commit, exact file path, copyright notice, license coverage, destination, and whether the change was copied or adapted. Preserve the upstream MIT notice with copied or substantially adapted code.

## Existing runtime dependencies

Dependency licensing remains governed by `frontend/package-lock.json`. This swath adds no dependency, media, imagery, dataset, or source feed.

## Live mobility / aircraft clean-room audit (2026-08-26)

- **Reference attempted:** `https://github.com/bilawalsidhu/gods-eye-view`.
- **Audit result:** the repository checkout failed because the build environment's GitHub CONNECT tunnel returned HTTP 403. Web research was also unavailable (HTTP 401). Exact aircraft file paths, immutable commit SHA, copyright notices, and repository license could therefore not be verified in this swath.
- **Provenance decision:** no God's Eye View source, assets, branding, media, or data were copied or adapted. The aircraft broker, normalized model, cache governor, and track engine are clean-room SpecterLoom implementations derived only from this build specification and the providers' public response shapes.
- **Provider access caveat:** OpenSky and adsb.lol endpoints are backend-only and provider identity is never blended. Current anonymous/authenticated quotas, terms, latency guarantees, geographic restrictions, and commercial-use permissions could not be verified from this environment. Production deployment remains gated on a human terms review; public reachability is not treated as production permission.
- **Implementation locations:** `backend/app/adapters/aircraft.py`, `backend/app/services/aircraft.py`, `frontend/src/mobility/trackEngine.ts`.
- **Dependencies/assets:** none added.

The shared model deliberately excludes owner/person enrichment, destination, airline, route prediction, and blocked-aircraft circumvention. Future vessel and satellite adapters may emit the same source-fix contract. Satellite propagation must identify its epoch and propagated visual state rather than represent a propagated coordinate as a source fix.

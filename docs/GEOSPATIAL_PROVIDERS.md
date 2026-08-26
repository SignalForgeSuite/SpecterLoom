# Geospatial provider stack

## Architecture

`GeoProviderManager` owns the base-provider catalog, active provider, health, persisted selection, fallback, and cleanup. `MonitorMap` consumes only the active provider's tile template and attribution. Observation fetching, filters, selection, weather polygons, transport lines, and point layers remain in the existing Monitor state and render above the base layer.

The manager deliberately avoids duplicate initialization: switching to the already-active provider is a no-op. A provider is marked degraded after repeated tile errors; a failed satellite provider falls back to Open Map while Monitor state and overlays stay mounted. The preference key is `specterloom.monitor.geo-provider` in local storage.

## Provider matrix: code license versus data terms

| Provider | SpecterLoom integration code | Data / imagery terms | Credentials and cost | Runtime status |
| --- | --- | --- | --- | --- |
| Open Map (OpenStreetMap standard tiles) | Repository code license only; it does not license map data or tiles. | OpenStreetMap data is ODbL and requires attribution. The community tile service has a separate usage policy, is best-effort, forbids bulk/offline prefetch, and may block heavy use. | No key and no direct fee. Production scale should use a policy-compliant hosted or self-hosted OSM-compatible endpoint. | Default and fallback. |
| Satellite (Esri World Imagery public REST service) | Repository code license only. | Esri imagery and its suppliers remain subject to Esri terms, service-specific metadata, attribution, and usage restrictions. Public endpoint availability is not a grant to scrape, bulk download, cache, or redistribute imagery. The UI keeps Esri attribution visible. Operators must revalidate terms for their deployment and volume. | Current public endpoint needs no app key. Availability and commercial-use rights are not guaranteed by this implementation. No automated billing logic. | Optional; gracefully falls back to Open Map. |
| Google Photorealistic 3D Tiles | No Google/Cesium SDK code was copied or bundled. | Google Maps Platform Terms, Map Tiles API policies, display/attribution rules, caching restrictions, and applicable Cesium renderer/license terms are separate from any repository code license. A Cesium ion token does not grant Google imagery rights, and a Google key does not grant Cesium ion assets or terrain rights. | A restricted Google Maps API key, enabled Map Tiles API, billing account, quota controls, and a supported 3D Tiles renderer are required. Requests are billable under Google's current pricing. | Disabled: `CREDENTIALS REQUIRED · BILLING AND A 3D TILES RENDERER REQUIRED`. |
| Existing Earth globe texture | Repository integration code only. | The texture source and Natural Earth fallback attribution are documented in `EARTH_GEOGRAPHY.md`; those rights are independent of base-map terms. | No premium credential. | Existing Earth mode remains unchanged. |

No Bing imagery, Cesium ion terrain/assets, scraped tiles, or third-party terrain dataset was added.

## Upstream audit

The requested repository is `bilawalsidhu/gods-eye-view`. This environment could not retrieve it: HTTPS clone and remote inspection were rejected by the network tunnel with HTTP 403, so no upstream source file was copied and **exact upstream file names are unverified**. This is an explicit audit limitation, not an inference that the upstream MIT license covers imagery. Before claiming parity, a follow-up audit must inspect its Cesium viewer/controller, imagery-provider switch, Google Photorealistic 3D Tiles setup, OSM fallback, terrain configuration, map-source state, attribution, provider errors, and quota controls at a pinned commit.

## Operator and quota notes

- Open Map is always usable without credentials; a failed optional provider never blanks Monitor.
- Satellite is opt-in and selection is preserved locally. The implementation creates no background provider, prefetch, offline cache, or duplicate provider reload.
- Premium 3D is not enabled merely because an environment variable exists. Renderer integration, credentials, billing, restrictions, and attribution must all be completed together.
- Browser tile requests expose the operator's IP address to the selected tile host. Local/degraded fallback means the existing locally generated Earth texture and interactive overlays remain available; this swath does not ship a local raster tile archive.
- Attribution is coupled to provider metadata and remains visible at the lower-right of the 2D map.

## Sources to revalidate before deployment

- OpenStreetMap copyright: <https://www.openstreetmap.org/copyright>
- OpenStreetMap tile usage policy: <https://operations.osmfoundation.org/policies/tiles/>
- Esri legal terms: <https://www.esri.com/en-us/legal/terms/full-master-agreement>
- Esri World Imagery service metadata: <https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer>
- Google Map Tiles API policies: <https://developers.google.com/maps/documentation/tile/policies>
- Google Maps Platform pricing: <https://mapsplatform.google.com/pricing/>
- CesiumJS licensing: <https://github.com/CesiumGS/cesium/blob/main/LICENSE.md>

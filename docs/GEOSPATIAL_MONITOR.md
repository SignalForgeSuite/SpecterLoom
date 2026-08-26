# Monitor geospatial renderer

The Monitor uses one observation/filter/selection store for every projection. The **2D** projection is a lightweight Web Mercator renderer with a provider-managed raster base layer; it retains clickable intelligence markers and overlays when tiles fail.

OpenStreetMap tiles require visible **© OpenStreetMap contributors** attribution and compliance with the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/). The UI includes the required attribution link.

The **Globe** projection uses the repository's existing `react-force-graph-3d` / Three.js renderer. Its neutral sphere and geographic graticule are generated locally, so fallback globe operation has no texture, imagery, API-key, or network dependency. Every projection consumes the same filtered `EventObservation[]` and dispatches the same `SELECT` action.

# Geospatial base-map providers

The 2D monitor uses **Open Map** (OpenStreetMap) by default and stores the operator's map-style choice locally in the browser. **Satellite** uses Esri World Imagery and displays its provider-specific attribution. Changing the base-map provider replaces only the tile URL and attribution; observations, filters, selection, clustering, overlays, projection state, and source refresh remain owned by the monitor runtime.

After repeated tile failures, the provider manager marks the selected provider degraded and falls back to Open Map without unmounting intelligence overlays. Open Map remains key-free and is always the fallback. Browser storage failures are non-fatal and simply restore the default on the next session.

**Google Photorealistic 3D is intentionally unavailable.** It requires valid credentials, billing, and a compatible renderer; the selector reports those requirements rather than simulating the service. Existing Abstract 3D and Earth Globe projections are independent of the 2D base-map selection.

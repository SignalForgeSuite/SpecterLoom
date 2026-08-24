# Monitor geospatial renderer

The Monitor uses one observation/filter/selection store for both projections. The **2D** projection is a lightweight Web Mercator renderer backed by the public OpenStreetMap raster tile service; it requires no API key and retains clickable USGS markers when tiles fail. Production deployments with sustained or heavy use should point the URL at an OSM-compatible provider or a self-hosted tile service rather than relying on the community tile servers.

OpenStreetMap tiles require visible **© OpenStreetMap contributors** attribution and compliance with the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/). The UI includes the required attribution link.

The **Globe** projection uses the repository's existing `react-force-graph-3d` / Three.js renderer. Its neutral sphere and geographic graticule are generated locally, so globe operation has no texture, imagery, API-key, or network dependency. Both projections consume the same filtered `EventObservation[]` and dispatch the same `SELECT` action.

# DriveBC road / transport disruption source

## Selected source and coverage

SpecterLoom uses the Province of British Columbia's official **DriveBC Open511**
events endpoint (`https://api.open511.gov.bc.ca/events`). Coverage is truthfully
limited to **British Columbia, Canada**. The adapter requests active events and
does not represent this regional feed as nationwide coverage.

DriveBC was selected over Google Maps and Waze because it is an official,
credential-free government feed with stable Open511 identifiers, event terms,
timestamps, status, road metadata, and GeoJSON geography where the agency
publishes it. SpecterLoom does not scrape Google or Waze and includes no private
mobile API access. Future credentialed providers can implement `SourceAdapter`
without changing `EventObservation` or the Monitor UI.

## Access, licence, and attribution

Data access is public and requires no API credential. Province of British
Columbia information is offered under the **Open Government Licence – British
Columbia**. Runtime source metadata carries the licence name, feed URL, coverage,
and the attribution `Source: DriveBC, Province of British Columbia (Open511)`.
Operators remain responsible for reviewing current source terms before
redistribution.

## Truth and lifecycle rules

* Open511 IDs form the `(source_id, source_record_id)` upsert key.
* Source event types and subtypes are retained in properties; closure,
  construction, incident, and road/weather condition semantics remain distinct.
* Point, LineString, MultiLineString, Polygon, and MultiPolygon coordinates are
  validated as WGS84. Only source-supplied geometry is stored. Text-only records
  receive no fabricated point and remain available in timeline and inspector.
* A repeated active ID is `UPDATED`. An ID absent from a successful active-feed
  refresh becomes `CLEARED`; it is retained for provenance and excluded by the
  default active transport filter.
* Failed refreshes preserve cached observations and alter only DriveBC health.

## Map-quality audit

The existing 2D engine uses standard OpenStreetMap raster tiles with contributor
attribution. At useful city/highway zooms it supplies roads, labels, and
city/province/country context. Transport overlays use restrained amber lines and
small existing point markers. Weaknesses are the single raster style, limited
label/overlay collision control, no vector-style contrast tuning, and direct use
of the community tile endpoint, which is not appropriate for unbounded
production traffic.

**Recommended next step:** retain an open map base, but move the existing 2D
renderer to a policy-compliant hosted OpenMapTiles/MapLibre vector style (or a
self-hosted OpenMapTiles deployment). This permits road/label contrast and zoom
tuning while keeping Google traffic/routing and authorized Waze for Cities data
as optional provider adapters rather than core map dependencies.

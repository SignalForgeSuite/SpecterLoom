# Earth globe geography

SpecterLoom's Earth Globe normally renders the NASA Blue Marble surface distributed by
the open-source `three-globe` project. The image is loaded directly at runtime; no API
key or paid imagery account is required. NASA imagery is generally not subject to
copyright in the United States, subject to NASA's media usage guidelines.

Imagery: <https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg>

NASA media usage guidelines: <https://www.nasa.gov/nasa-brand-center/images-and-media/>

If that image cannot be loaded, the globe visibly reports **BASE IMAGERY UNAVAILABLE**
and uses an offline, low-resolution tracing of the Natural Earth 1:110m **Land** dataset.
Natural Earth data is in the public domain. The reduced coordinates live in
`frontend/src/monitor/earthGeography.ts` and are visual context, not authoritative
political or analytic boundaries.

Fallback source: <https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/>

Fallback terms: <https://www.naturalearthdata.com/about/terms-of-use/>

The operational overlay coordinates remain the unmodified WGS 84 longitude/latitude
provided by USGS and NWS. The globe does not require Cesium ion, an access token, or a
paid map API.

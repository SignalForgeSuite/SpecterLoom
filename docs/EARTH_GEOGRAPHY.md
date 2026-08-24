# Earth globe geography

SpecterLoom's Earth Globe uses an offline, low-resolution tracing of the Natural Earth
1:110m **Land** dataset to keep the continents recognizable when no network imagery is
available. Natural Earth data is in the public domain. The reduced coordinates live in
`frontend/src/monitor/earthGeography.ts` and are visual context, not authoritative
political or analytic boundaries.

Source: <https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/>

License and terms: <https://www.naturalearthdata.com/about/terms-of-use/>

The operational overlay coordinates remain the unmodified WGS 84 longitude/latitude
provided by USGS and NWS. The globe does not require Cesium ion, an access token, a paid
map API, or remote imagery.

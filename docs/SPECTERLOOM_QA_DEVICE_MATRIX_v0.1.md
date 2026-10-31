# SpecterLoom — Acceptance Gates and Field Test Matrix (v0.1)
Date: 2026-10-13
Status: Working engineering checklist. Assertions below are goals, not verified results.

## Product promise
Help an ordinary person distinguish relevant, source-grounded conditions from noise, make a practical preparedness decision, and recover useful context when their connection or source fails. An alarming visual is never evidence by itself. No unsupported 2030 predictions.

## Quality gates for ALL modules
- **Truth and provenance:** source URL, retrieval time, original observation time when available, verification class, and explicit UNKNOWN/UNAVAILABLE/STALE states. No invented locations or live labels.
- **Outcome:** every module has a single testable user action (example: identify official highway camera source and open provider viewer).
- **Resilience:** timeouts show a bounded explanation and preserve last *labeled* cache where supported; no infinite spinner and no invisible data fallback.
- **Interaction:** keyboard, mouse, touch, screen reader labels and visible focus, minimum 44x44 CSS-pixel coarse-pointer targets where practical.
- **Security/privacy:** only public or user-authorized sources. No credentials in browser logs/URLs, no unauthorized device access, no private plate/person tracking.
- **Performance/cost:** no unbounded polling or third-party tile/API flooding; track quota and requests per interaction.

## Mandatory device/browser matrix
- Windows desktop: Chrome/Edge, mouse wheel, drag, keyboard, 100/125% scale.
- iPad: Safari portrait + landscape, one-finger pan, two-finger pinch, tap pin, navigate with overlays, rotate and return.
- iPhone/Android: Safari/Chrome in portrait, select pin, read source inspector, open provider link, no horizontal overflow.
- Reduced network: simulated Slow 3G + failed GIS/Overpass provider. Status should be legible and distinct from zero verified cameras.

## Camera Atlas v0.3+ pilot: acceptance scripts
1. Load map with all providers; distinguish AVAILABLE from UNAVAILABLE and 0 results. Record actual counts.
2. Zoom 9→11 with mouse wheel, via + button, and with two-finger touch; no browser page zoom, no jumping center > one viewport.
3. Pan across 3 city blocks with mouse and single touch; map tiles do not blank/flicker; controls stay operable.
4. Switch Street→Topographic→Street; maps and markers agree geographically.
5. Tap a TxDOT point: source, coordinates, provenance and official link visible; if online snapshot exists, render actual JPEG. If not, show honest fallback.
6. Toggle ALPR: never equate community mapping with confirmed Flock hardware, never display private image or plate records.
7. Open FAA catalog: clearly marked EXTERNAL, no claims that FAA pins are imported.
8. Rotate iPad portrait ↔ landscape while a pin is selected; no clipped modal or inaccessible close action.
9. With upstream failures, UI explains which provider failed; state remains usable.
10. Inspect request volume and load latency; avoid repeated catalog downloads on unrelated UI interactions.

## Quantified exit targets (proposed, require real-device baseline)
- 100% of pins with valid source/retrieval labeling; 0 fabricated live/verified statuses.
- At least 9/10 successful basic tasks across two people who did not build the interface.
- No layout overflow at 375px phone and 768px tablet viewport.
- All high-priority controls usable via touch and keyboard; no blocks of smaller than 44px coarse targets.
- First useful map feedback within 3 seconds on typical broadband, or clear loading state; upstream availability tracked separately.
- No production promotion until the critical-path tests are recorded as PASS with device/browser/date and screenshot when useful.

## Evidence log template
Date/Device/OS/Browser | Feature | Scenario | Expected | Actual | PASS/FAIL/BLOCKED | Screenshot link | Git SHA | Follow-up owner

## Release policy
Ship to Preview; run CI and device acceptance; only promote to Production with operator approval. Keep Preview Neon separate and protect saved shared broadcaster presets.

# SpecterLoom current-state audit and engineering checkpoint
Date: October 20, 2026 (America/Chicago)
Scope: repository, hosted metadata, read-only Preview database, code review, local automated tests, limited browser acceptance.
Status: development / Preview. This is not a Production approval.

## Executive finding
The inherited baseline is real and substantially implemented, but is not an accepted release. The highest-impact finding was missing authentication on investigation CRUD and all investigation ingestion/transform routers. An unauthenticated application request to Preview returned 200 [] before remediation. The same omission exists in Production's deployed source. The fix now requires the existing bearer session; it does not introduce per-user case ownership.

Security-only Production candidate: https://github.com/SignalForgeSuite/SpecterLoom/pull/96 (draft; no merge authorized).
Do not merge the feature stack as a substitute for this narrow security fix.

## Verified systems and versions
| Item | Direct evidence |
|---|---|
| Repository | SignalForgeSuite/SpecterLoom; private; default main |
| Starting development branch | feature/global-newsroom-20261011 at 54a6b6640d769b94b47dc17bce01163be6c3956a |
| Starting Preview | READY; dpl_3YgFyzCSNsbsRLWx3QZXKCwGgBS2 |
| Production | READY; beff7c23334a54a0ab66fca743bc7405bd02b6ce; dpl_Gy6fRZ3CzapjmRD9EcNUYLkzR2b7 |
| Development versus main at audit | 77 commits ahead, 0 behind; 18 changed files |
| Vercel | prj_Ou0hsb0Uu0zA01kXZRQazHQnhIAH; team_JQSFNSUrtf2NGH7V6Oq2pCUq; Services frontend/backend; Node 24.x |
| Neon | cool-firefly-33625726; Preview br-wandering-breeze-b84t4m6v is ready, named preview/feature/global-newsroom-20261011 |
| Database read-only count | 0 investigations, 0 evidence, 13 broadcast presets, 1,790 observations |
| Application auth patch | a28da120601405579ceef91361b3e2ffbfe30a97; deployed READY; CI success |
| Camera/mobile patch | ea256972c4faca3a401c97a6bc654b0dc62023df; final deployment evidence in session EOD |
| Isolated main-based auth candidate | 312378678b1c1f92416fda03e5cd7966ed6af65e; PR #96 |

Stable Preview: https://specterloom-git-feature-globa-b02203-signalforgesuites-projects.vercel.app
Production: https://specterloom.vercel.app

No newer starting branch head or Vercel deployment than the October 13 checkpoint was found. Database observations were updated October 20, so code age does not imply data age.

Database tables: auth_sessions, broadcast_presets, entities, entity_evidence, event_observations, evidence, feed_health, investigations, relationship_evidence, relationships, users.
Hosted PostgreSQL support is present in database.py and neon_init.py; SQLite remains supported locally. The named database was directly queried. Secret environment values were not fetched; deployment-to-database URL binding was not independently inspected.

## Module classification
“Verified” below is explicitly scoped to the tested layer, not a blanket product claim.

| Module | Classification | Evidence and remaining acceptance |
|---|---|---|
| Investigation / History | PARTIALLY WORKING | Authenticated SQLite create, save, reopen, metadata, transforms and graph persistence pass. Hosted browser save/refresh/reopen BLOCKED by application login. Empty hosted vault is not proof of failure. |
| Monitor | PARTIALLY WORKING | Stored USGS/NWS records and source health confirmed. Local normalizer, freshness, cache and handoff tests pass. Aircraft live behavior and interactive map acceptance remain UNKNOWN. |
| Event Timeline | IMPLEMENTED / NEEDS TESTING | Uses shared Monitor observations/filter state and EventSignalBrief, with Add to Investigation. Source review and existing state tests; no authenticated browser acceptance. |
| Country Intelligence | IMPLEMENTED / NEEDS TESTING | World Bank context/trends, observation year and provenance present; fixture tests pass. Current live country coverage not measured. |
| Global Newsroom | PARTIALLY WORKING | 13 shared database presets confirmed; resolver, optional live check, favorites and admin controls implemented. Playback and iPad return navigation not tested this session. A saved preset does not establish LIVE. |
| Camera Atlas | PARTIALLY WORKING | TxDOT ITS catalogs/snapshot pathway, GIS fallback, OSM ALPR and tile map implemented. Added 10 passing provider tests. Actual live camera images, current ALPR availability, map/pinch acceptance remain unverified. |
| FAA weather cameras | CONFIGURED / NO LIVE CAPABILITY | External catalog link only. No direct FAA point/image integration. |
| Sources / Adapters | PARTIALLY WORKING | Five registered static Monitor adapters; aircraft separate. Sources workspace still emphasizes USGS while other modules have separate status formats. |
| Alerts | PLANNED | Static shell. No implemented rule execution or delivery engine found. READY branding is not operational alerting. |
| Field / Sensors | CONFIGURED / NO LIVE CAPABILITY | Static shell with zero sensors/links; no live integration established. |
| Research / Evidence | PARTIALLY WORKING | Evidence persistence exists through Investigations; dedicated Research workspace is a shell without task persistence. |
| Offline readiness / Watch Zones | PLANNED | Stored source cache exists, but this is not proven offline browser operation. No accepted Watch Zone workflow. |

## Source evidence
Read from Preview feed_health and event_observations; these are stored ingestion facts, not fresh probes made by this audit.
| Source | Stored state | Latest relevant evidence |
|---|---|---|
| USGS | HEALTHY | 647 records; latest retrieval 2026-10-20 21:25:28.984Z |
| NWS | HEALTHY | 1,143 records; latest retrieval 2026-10-20 21:25:29.240Z |
| Hydro-Québec | HEALTHY | Successful ingestion status at 21:25:29.097Z; 0 stored records, which does not alone establish a defect |
| NASA FIRMS | OFFLINE / unconfigured | Missing NASA_FIRMS_MAP_KEY reported; do not imply active thermal monitoring |
| DriveBC | OFFLINE | Last error UPSTREAM_5XX / HTTP 500; 3 consecutive failures |
| TxDOT / OSM ALPR | UNKNOWN live state | Authenticated upstream retrieval not exercised; deterministic tests only |
| YouTube | UNKNOWN live availability | Presets preserved; key logging suppression confirmed in source, runtime log secrecy not comprehensively audited |

## Changes made
1. Authentication: eight investigation routers now require current_user, covering both local paths and /api aliases. Tests use real bearer-session validation, with explicit anonymous clients for denial tests. Added 50 auth/persistence test cases.
2. Camera provider resilience: validate top-level payload types; skip malformed records/coordinates; retain good district results with PARTIAL status; distinguish Overpass timeout remarks from successful empty results; preserve community provenance and reject out-of-pilot ALPR coordinates.
3. Snapshot validation: decode and verify JPEG structure with Pillow, enforce size/pixel bounds, and retain district/ID allowlisting. “Available snapshot links” does not assert a working image.
4. Camera UI: prevent older requests overwriting newer filter results; label retrieval time and retained stale results on failure; use 44px coarse-pointer controls and separate narrow-map controls.
5. Isolated Production auth candidate prepared as PR #96. No Production merge/deploy, data migration/reset, preset overwrite, or domain change.

## Systems connection audit
Already present: Monitor observation -> case graph/evidence; Timeline -> EventSignalBrief -> case action; EventSignalBrief -> news search; generic Newsroom navigation. Do not rebuild these.
The Monitor handoff retains source ID/reference, source event and retrieval timestamps, verification/freshness states, and raw evidence metadata. Existing tests verify deduplication and case separation. Evidence SHA here is a stable source-record identity hash, not a hash of the full canonical evidence payload; document or improve that distinction before stronger integrity claims.

| Rank / connection | Benefit | Complexity | Reliability | Data needs | Ongoing cost | Privacy | Reuse | Testing |
|---|---|---|---|---|---|---|---|---|
| 1. Accept existing Monitor/Timeline -> Investigation round trip | High: useful evidence survives navigation | Low | Local tests already strong; hosted unverified | Existing observation and case IDs | No new paid service | Case access control required | Very high | Save, refresh, reopen and compare original URL/times |
| 2. Shared per-source health/freshness presentation | High: distinguish outage, missing config, empty and cached | Low–medium | Deterministic contracts; upstream remains independent | Existing health records + camera/Newsroom adapters | No new paid service | Low; never expose request secrets | High | Fixture matrix across all modules |
| 3. Event -> Camera Atlas geographic context | Medium–high in North Texas pilot | Medium | Geographic proximity only, never event corroboration | Valid event coordinates, explicit radius and pilot bounds | Existing feeds; avoid automatic refetch | Do not persist home/work locations implicitly | High | Boundary, missing coordinates, out-of-pilot and return-navigation tests |
| Park: geographic Newsroom matching | Medium | Medium–high | Channel region is weak evidence of event coverage | Verified coverage metadata | Potential provider quota | Low | Medium | Must distinguish related search from corroboration |
| Park: Watch Zones | High potential | Medium–high | Requires source coverage/freshness and delivery rules | Private saved locations, ownership and retention rules | Unknown until design | High sensitivity | Medium | Auth isolation, radius, stale/offline and deletion |
| Park: unified hypothesis workspace | Medium | High | Needs provenance/version rules | Existing evidence plus explicit claim model | Storage/maintenance | Case privacy | Medium | Conflicting sources, uncertainty and revision history |

Smallest useful sequence: close anonymous case access -> accept existing case handoff on hosted Preview -> unify source-state wording -> add explicit geographic camera handoff. No new Watch Zone or alert infrastructure in this patch.

## Architecture and technical debt
- Thirty branches and 15 open PRs existed at audit start. Draft #91 is stacked on #90 -> #89 -> #88 -> #87 -> main. Several older open drafts correspond to work already represented in main; compare before cleanup. No branches/PRs deleted or closed.
- PR #66 is an older provider-map change and may overlap existing GeoProviderManager work. Mergeability was UNKNOWN; no merge attempted.
- Feature branch has 77 commits beyond Production. Security release must remain separate from that backlog.
- Authentication does not equal tenant isolation: no per-user investigation ownership policy is implemented by this fix.
- Image bytes use a local filesystem directory; durable hosted image retention is not established. Neon persistence alone does not persist original image files.
- Camera provider calls remain sequential, uncached, and re-fetch district catalogs per snapshot. Performance/rate-limit optimization remains DO NOW after functionality acceptance.
- OSM/TxDOT record caps and incomplete geography need explicit truncation telemetry. Camera clustering is not implemented.
- Browser/HTTP fetch helpers generally lack a shared request deadline; long provider chains can leave long loading states.
- Frontend bundle is approximately 2.26 MB minified / 651 KB gzip; lazy-loading heavy graph/map modules is a candidate after task acceptance.
- Camera Atlas uses a separate map implementation from Monitor's provider architecture. Consolidation requires behavior tests first.
- Event dialog has Escape/backdrop dismissal, but complete keyboard focus management is not accepted.
- CI runs on PR changes; direct push trigger names an older branch. Existing open PR currently supplies checks. Do not assume every future standalone branch has equivalent gates.
- HTTPX logging is suppressed in broadcasts.py; this is source-level evidence only.
- Alerts and Research launcher READY labels overstate shell implementation; classify them honestly before release.
- Frontend network/image tests are not browser acceptance tests.

## Testing and release criteria
Local environment: Linux, Python 3.12, Node 24.19; CI uses Python 3.11.
Baseline frontend: 76 PASS; build PASS. Initial backend attempt: 148 PASS / 6 FAIL due to missing socksio in this runtime's SOCKS proxy setup. Installing that local support dependency resolved the environment issue; no dependency change shipped for it.
After auth patch: 204 backend PASS.
After camera patch: 214 backend PASS, 76 frontend PASS, frontend build PASS.
Local checkout retrieved source through GitHub connector; binary visual assets were not downloaded. Build's missing login-background warning reflects this local subset; deployed login background rendered correctly.

| Device/browser | Feature/scenario | Expected | Actual | Result | Evidence / commit | Follow-up |
|---|---|---|---|---|---|---|
| Linux / FastAPI TestClient | All investigation methods, local and /api, missing/invalid session | 401 | 48 denial cases pass | PASS | test_investigation_auth.py / a28da12 | Repeat deployed route smoke after releases |
| Linux / FastAPI TestClient | Auth save -> new session -> reopen; revoke | Preserve case; revoked token rejected | Both prefixes pass | PASS | 2 lifecycle cases / a28da12 | Hosted browser acceptance |
| Linux / pytest | Monitor -> case evidence, dedup, isolation | Original provenance and separate case graphs | Existing tests pass | PASS | test_monitor_handoff.py | Hosted round trip |
| Cloud Chrome | Preview login | Visible secure sign-in form | Rendered with background | PASS | Starting Preview 54a6b66 | Sign-in needed for protected tasks |
| Cloud Chrome | Preview case API without session | Authentication required | JSON Authentication required rendered after patch | PASS, body-level | Stable Preview after a28da12 | Tool fetch classified 401 as deployment auth; browser confirmed application response |
| Linux / mocked provider HTTP | Malformed/partial camera payloads, snapshots | No crash; truthful status; valid JPEG only | 10 tests pass | PASS | test_camera_atlas.py / ea25697 | Live authorized camera acceptance |
| Linux / Node | Frontend contract/state tests | Existing behavior retained | 76 tests pass | PASS | frontend/tests / ea25697 | Component interactions not covered |
| Linux / Vite | Frontend compilation and bundle | Build completes | Build passed; large chunk warning | PASS, build only | ea25697 | Performance budget |
| Cloud Chrome | Authenticated save/reopen, Newsroom playback, Camera Atlas | Complete user tasks | Blocked by application sign-in | BLOCKED | No session available | Owner sign-in/field test |
| iPad Safari portrait/landscape | Pan/pinch/pin/rotate/return | Stable touch and layout | Not executed | BLOCKED | CSS and touch code only | Real iPad matrix |
| Phone Safari/Chrome 375px | No overflow; readable inspector; 44px controls | All essential actions usable | Not executed | BLOCKED | Narrow-map changes are built only | Real device or supported viewport runner |
| Reduced network | Real provider timeouts/latency | Bounded feedback and labeled cache | Fixture failures pass; real timing unknown | BLOCKED for field acceptance | No measured p95 | Establish request/load baseline |

Record future runs with device/OS/browser, scenario, expected/actual, PASS/FAIL/BLOCKED, evidence URL, commit/deployment and owner.
Release gates: 0 anonymous case endpoints; all backend/frontend checks pass; create-save-refresh-reopen and provenance handoff pass on hosted Preview; real TxDOT image or honest fallback accepted; tablet/phone critical tasks pass; no credentials in logs; source freshness and failures visible; Production approval recorded.
Latency/interaction p50/p95, API request count per user task, cache hit rate, actual hosting/API cost and mobile overflow measurements remain UNKNOWN. No fabricated metrics.

## Priorities
DO NOW:
1. Review and approve the isolated auth hotfix only after its CI passes; retain the Production gate.
2. Complete authenticated hosted case/Monitor handoff acceptance, then Camera Atlas/Newsroom field acceptance.
3. Unify source-state truth and bound/collapse camera requests before new integrations.

PARK: Watch Zones, new feeds, direct FAA integration, offline packaging, resilience scoring and broad UI redesign.
TOSS: unsupported catastrophe predictions, assumed manufacturer/coverage claims, and treating build success as user-task acceptance.
BLOCKED: real iPad/phone testing and authenticated browser workflows pending sign-in/device access; FIRMS configuration; current DriveBC upstream failure.

## Engineering EOD / continuity
Starting state: October 13 code on active Preview; empty case vault; 13 presets; uncertain camera and tablet acceptance.
Changes: authentication guard, isolated release candidate, malformed camera handling, JPEG validation, refresh-order safety, touch sizing and narrow-layout control placement.
Verified outcomes: local suite and build results above; deployed auth response; database counts and source timestamps.
Remaining defects: Production source still lacks auth until approved release; shared case ownership; hosted image durability; camera request cost/performance; UI shells and incomplete device acceptance.
Preview: stable URL above. PRs: #91 existing feature stack, #96 isolated auth candidate.
Decisions: retain existing architecture and branch; use existing session model; preserve stored records; no extra paid services; no Production release.
New risks: anonymous case API, local-only image storage, misleading shell readiness, per-user isolation absent.
Next three actions: release decision on #96; authenticated hosted round trip; camera/mobile field acceptance and request profiling.
Owner should test: login -> new case -> add manual entity -> refresh -> History -> reopen; Monitor Add to Investigation -> reopen -> compare URL/timestamps; Camera Atlas tap/drag/pinch/rotate; Newsroom play/return.
Recommended canonical location: repository docs/ for engineering checkpoints and acceptance logs, alongside the existing QA matrix. This new dated file preserves existing documentation.
Work stops when the active session ends; no background monitoring or scheduled notifications were created.

## Final release evidence
- Camera/mobile code ea256972c4faca3a401c97a6bc654b0dc62023df deployed READY as dpl_8iFubKtSkFWEQnZLaiCfDQrf9tbV. Stable branch alias verified against this deployment.
- Preview CI PASS: https://github.com/SignalForgeSuite/SpecterLoom/actions/runs/39504987005
- Isolated main-based security candidate CI PASS: https://github.com/SignalForgeSuite/SpecterLoom/actions/runs/39505026655
- Final read-only counts unchanged: 0 investigations, 13 presets, 1,790 observations.
- PR #96 is NOT release-ready: its separate Vercel Preview failed resource provisioning despite passing code CI. Production remains beff7c2.

## Provisioning blocker discovered at final release check
The isolated security branch's Vercel deployment dpl_AzzM6rs29KNLnFxyvHDauzN7tTsJ failed with BUILD_FAILED / Resource provisioning failed, before any build events were returned. GitHub frontend/backend jobs passed, but the overall Vercel status is failure. Do not equate code CI with a successful release candidate deployment.
Neon directly reports free_v3 and branches_limit = 10; the project already had 10 branches at audit. This is strong evidence of a capacity blocker for a new automatically provisioned Preview branch, but the Vercel error did not explicitly identify Neon, so the causal attribution remains an inference.
No database branch was deleted and no paid tier was enabled. Resolve provisioning before requesting Production release approval. Any retirement of an old Preview database requires explicit owner approval after reviewing and preserving its data; no candidate has yet been approved for deletion. The active development branch deployed successfully using its existing Preview resources.

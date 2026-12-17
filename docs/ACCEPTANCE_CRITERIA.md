# Acceptance and test matrix

Results must identify the candidate, platform, effective runtime, checks run and observed outcomes. Use PASS, FAIL, PARTIAL, BLOCKED, NOT RUN, or UNKNOWN. No substitution of mocked evidence for live release criteria.

For v0.1.1, live endpoint evidence covers repository identity and visibility, daily views and daily clones. Retain the original P02 and P09 evidence for the legacy collector separately; it does not verify this candidate. Continue to verify legacy behavior where it is needed for migration or offline compatibility.

| Phase | Observable gate and verification |
| --- | --- |
| P00 | Independently rooted clone at approved SHA; unchanged license; scoped branch based on `main`; diff check, local link check, scoped privacy/history audit, and recoverable checkpoint. |
| P01 | Every metric maps to an official endpoint/field, permissions, retention and limit behavior. Review example records for valid/missing/partial/unavailable/zero and specify migration, deletion and concurrent-writer semantics. |
| P02 | Node native unit and integration suites cover multi-target collection, schema rejection, retry limits, redaction and partial failures. Authorized read-only live collection verifies the three active endpoint contracts. Legacy pagination and asset checks remain offline compatibility coverage, not requirements for the live credential. |
| P03 | Replaying the same day produces one daily record; overlapping windows do not inflate values; simulated failure preserves last good data; migration and simultaneous-writer cases produce validated JSON without lost updates. |
| P04 | One HTML artifact with no runtime CDN; EN/AR switches LTR/RTL; all three themes and keyboard flows work at desktop/tablet/mobile widths. Verify chart/table summaries, matching-range repository comparisons, missing states, coverage by date, and CSV/JSON exports against synthetic expected outputs. The same-origin v2 feed exposes `updatedAt`, not individual collection timestamps or private history. |
| P05 | Observed synthetic CI and authorized manual RepoPulse runs pass on GitHub Actions. Verify opt-in on `main`, SHA pins, job permissions, serialization and failure reporting. Inspect Pages for approved public data only, respecting `publishFrom` and fresh identity and visibility checks. Observe a scheduled run before verifying scheduling. |
| P06 | Threat and provenance review covers credential paths, XSS/CSV/path defenses, private data boundaries and license inventory. No unresolved material finding. |
| P07 | Native suites pass on Windows and Linux with supported LTS. Browser matrix verifies Chromium, Firefox and WebKit or documents an owner-approved support change. Independent reviewer records findings and rechecks fixes. |
| P08 | Credential-free demo and authorized single-repository installation and migration rehearsals follow documentation successfully; upgrades do not reinitialize history. |
| P09 | Every mandatory criterion has recorded current evidence. Package inventory excludes private data, SHA-256 is reproducible for the candidate artifact, and release notes identify limitations. |
| P10 | Verify `main` and environment protections, state branch rules, explicit owner authorization, approved source/target revisions, intended visibility and template settings before authorized publication. Verify the published tag, artifacts and demo afterward. |

The phase gates above describe required evidence, not current pass status. Historical P05 runs do not establish scheduling or deployment for the [RepoPulse workflow](../.github/workflows/live-pages.yml). In the original P02, six of seven endpoints passed live; the owner accepted development with Release Assets verification deferred to mandatory P09 evidence for that architecture. See the [changelog](../CHANGELOG.md) for later runtime and isolated Release Assets verification. Local synthetic tests on Node 24 do not establish live access or Node 26 compatibility.

## Component traceability

| Component | Requirements | Required observable checks |
| --- | --- | --- |
| API client and authentication | FR-01, FR-02, FR-05 | Cover metadata, daily views and daily clones for the live workflow; block off-origin redirects, prohibit target write methods and token leaks, and distinguish permission errors from throttling. Legacy compatibility checks still cover pagination loops and legacy endpoint contracts. |
| Collector | FR-01–FR-03 | Two synthetic repository identities stay isolated; one endpoint failure preserves previous good rows and reports partial status; changed slug cannot merge a different ID. |
| Validation and history | FR-03, FR-07 | Verify zero, missing, partial, unavailable, unknown version and integer overflow fixtures. Replay yields no duplicate date keys; interrupted replace retains valid history; two writers cannot silently overwrite. |
| Analytics | FR-03, FR-04 | Live: two daily unique values 2 and 3 yield labeled sum 5, not period uniques. Offline legacy checks: two overlapping rankings show one snapshot; cumulative asset decreases produce no download delta, including 150 → omitted → 120 on one day. Reject a next-page URL that changes release ID, even on the same host and repository. |
| Dashboard and template | FR-04, FR-06, FR-07 | Demo boots without credentials or a CDN; the browser requests the same-origin feed only; both locales, directions, layouts and exports pass; public package contains only synthetic fixture data. |
| Automation and recovery | FR-03, FR-05, FR-07 | Observe manual and scheduled runs. Verify `collect` refuses missing or invalid state, concurrent writers cannot overwrite history, and rollback preserves newer observations. Check that redacted output reports partial failures. |

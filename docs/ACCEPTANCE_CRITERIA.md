# Acceptance and test matrix

Results must identify the candidate, platform, effective runtime, checks run and observed outcomes. Use PASS, FAIL, PARTIAL, BLOCKED, NOT RUN, or UNKNOWN. No substitution of mocked evidence for live release criteria.

| Phase | Observable gate and verification |
| --- | --- |
| P00 | Independently rooted clone at approved SHA; unchanged license; local feature and develop refs; diff check, local link check, scoped privacy/history audit, and recoverable checkpoint. |
| P01 | Every metric maps to an official endpoint/field, permissions, retention and limit behavior. Review example records for valid/missing/partial/unavailable/zero and specify migration, deletion and concurrent-writer semantics. |
| P02 | Node native unit and integration suites cover multi-target pagination, schema rejection, retry limits, redaction and partial failures. Authorized read-only live collection verifies actual endpoint responses and access. |
| P03 | Replaying the same day produces one daily record; overlapping windows do not inflate values; simulated failure preserves last good data; migration and simultaneous-writer cases produce validated JSON without lost updates. |
| P04 | One HTML artifact with no runtime CDN; EN/AR switches LTR/RTL; all three themes and keyboard flows work at desktop/tablet/mobile widths. Verify chart/table summaries, missing and stale states, import and CSV/JSON exports against synthetic expected outputs. |
| P05 | Observed CI and authorized manual collector runs pass on GitHub Actions. Workflow audit verifies SHA pins, explicit permissions, serialization, failure reporting, and no public analytics artifacts. Observe a scheduled run before verifying scheduling. |
| P06 | Threat and provenance review covers credential paths, XSS/CSV/path defenses, private data boundaries and license inventory. No unresolved material finding. |
| P07 | Native suites pass on Windows and Linux with supported LTS. Browser matrix verifies Chromium, Firefox and WebKit or documents an owner-approved support change. Independent reviewer records findings and rechecks fixes. |
| P08 | Credential-free demo and authorized private installation/upgrade rehearsals follow documentation successfully; destructive recovery is not required to upgrade. |
| P09 | Every mandatory criterion has recorded current evidence. Package inventory excludes private data, SHA-256 is reproducible for the candidate artifact, and release notes identify limitations. |
| P10 | Verify both protections, explicit owner authorization, approved source/target revisions, intended visibility and template settings before authorized publication. Verify the published tag, artifacts and demo afterward. |

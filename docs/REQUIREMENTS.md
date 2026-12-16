# v0.1.1 requirements

These are requirements, not a list of verified features. The dashboard covers daily views and clones, including daily uniques where available; other metrics and operation health stay in private history. See [architecture](ARCHITECTURE.md) for the implemented boundaries.

- FR-01: Track multiple configurable GitHub repositories without modifying them. Reusable examples must not contain personal targets.
- FR-02: Collect views and daily uniques, clones and daily uniques, stars, forks, actual subscribers, release-asset downloads, referrers and popular content. Verify endpoint schemas, retention, permissions and rate limits against official GitHub documentation.
- FR-03: Preserve UTC history beyond native retention, backfill available days, run daily on a best-effort basis, deduplicate idempotently and prevent concurrent writes. Version and safely migrate data. Preserve prior good data during failures. Distinguish missing, unavailable, partial and zero; account for deleted entities and reset counters.
- FR-04: Deliver one HTML file with inline CSS/JS, separate JSON, responsive keyboard-accessible charts and tables, EN/AR and direction switching, system/light/dark themes, repository comparison, date controls, valid aggregation, traffic/clones/stars/forks, referrers/content, release breakdown, freshness, empty and error states, and safe CSV/JSON export. Support local use without credentials via synthetic demo and safe import or a local static server.
- FR-05: One opt-in workflow on `main` handles manual initialization, scheduled or manual collection and Pages deployment. Use one read-only target PAT and separate native job permissions for encrypted writes to `repopulse-state` and deployment. Test validation, failure reporting and concurrent writes. Exact schedule execution is not guaranteed.
- FR-06: Cover setup in one installation repository, target and secret configuration, explicit activation, initialization or migration, collection and dashboard access. The demo requires no credentials.
- FR-07: Each user owns their instance, credentials and data. Distribute only reusable source, docs, examples, tests, workflows and synthetic data. Treat Pages as public. Require an explicit `publishFrom` date for each target and verify identity and public visibility before publication.

Never sum overlapping traffic windows. Label sums of daily uniques as sums of daily uniques, not period-level unique people. Asset downloads do not represent installs, clones, or generated source archive downloads.

Security gates include schema validation, safe paths, text-safe UI rendering, CSV formula mitigation, no secrets in client/logs/history, pinned action revisions, token expiry/rotation, and explicit publication authorization. See the [security model](SECURITY_MODEL.md).

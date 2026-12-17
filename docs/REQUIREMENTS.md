# v0.1.1 requirements

These are requirements, not verification results. The installation stores only traffic explicitly approved for permanent public disclosure. The richer legacy dataset remains offline. See [architecture](ARCHITECTURE.md) for the operating boundaries.

- FR-01: Track multiple approved public repositories without modifying them. Never monitor the writable installation itself. Use synthetic examples only.
- FR-02: Read repository metadata to verify identity and visibility. Collect only daily views, clones and their respective daily uniques. Verify [endpoint contracts](API_CONTRACTS.md), retention, permissions and rate limits.
- FR-03: Preserve eligible UTC traffic beyond native retention. Backfill available days within each approval window, deduplicate by repository ID and day, preserve prior good observations and reject conflicting writes. Distinguish gaps and partial observations from measured zero. Validate the public schema and 48 MiB bound before writing `history.json` on `repopulse-state`; never truncate history to fit. Migration must verify the eligible subset, not copy the original dataset.
- FR-04: Deliver one HTML file with inline CSS/JS and a separate JSON feed. Provide responsive keyboard-accessible charts and tables, EN/AR and direction switching, system/light/dark themes, repository comparison, date controls, valid traffic aggregation, freshness, empty and error states, and safe CSV/JSON exports. Support a credential-free synthetic demo.
- FR-05: One opt-in workflow on `main` handles one-time empty initialization, scheduled or manual collection and Pages deployment. Use two environment secrets: a read-only target PAT and target approvals. Use native job permissions for installation writes and deployment. Report failures without revealing private inputs. Daily scheduling is best effort.
- FR-06: Cover setup in one installation repository, target and secret configuration, explicit activation, initialization or migration, collection and dashboard access. The demo requires no credentials.
- FR-07: Each user owns their instance, credentials and data. Distribute only reusable source, docs, examples, tests, workflows and synthetic data. Treat state, artifacts and Pages as public. Require explicit approval for the numeric ID, label, views, clones, daily uniques, states and observation dates from the inclusive UTC `publishFrom` date. Verify identity and public visibility before writing and again before deployment. A later exclusion cannot retract prior commits.

Never sum overlapping traffic windows. Label sums of daily uniques as sums of daily uniques, not period-level unique people.

Security gates include schema validation, safe paths, text-safe UI rendering, CSV formula mitigation, no secrets in client/logs/history, pinned action revisions, token expiry/rotation, and explicit publication authorization. See the [security model](SECURITY_MODEL.md).

# RepoPulse v0.1.3 — System Health

Git tag: `v0.1.3` · Package version: `0.1.3` · Production status: **Accepted** · Publication record: [GitHub Release](https://github.com/abinadwan/RepoPulse/releases/tag/v0.1.3)

The owner accepted production `main` at `be46d5f198f82885b2531c5b77f58f6cb4553bbe`, closed P03-02 and authorized official publication. Production run [`52144334083`](https://github.com/abinadwan/RepoPulse/actions/runs/52144334083), attempt 1, passed collection of all eight approved repositories, history preservation, dependent deployment and independent served-feed verification. The feed artifact and served bytes matched at SHA-256 `e477b8b56cd6817928d5e646af8bbb554e467f878e9d1d7f2f210c4c05a718f7`. The latest published stable release remains [v0.1.2](https://github.com/abinadwan/RepoPulse/releases/tag/v0.1.2) until the v0.1.3 tag, assets and GitHub Release are verified.

## Changes since v0.1.2

- **Approved operational health:** project only `overall`, `freshness`, `lastSuccessfulCollectionAt`, `lastSuccessfulDeploymentAt`, `latest.collection/deployment/pipeline`, and `rates.collection/deployment/pipeline` into the public v2 feed. The bilingual dashboard separates operational signals from traffic coverage and retains unknown rather than implying that a successful workflow means complete observations.
- **Evidence-bound historical handoff:** post-deployment verification retains a bounded internal health artifact. Subsequent publications accept it only after digest and authenticated Actions repository/workflow/run/attempt/HEAD checks. A shifted rolling 30-day window has unknown (`null`) aggregate rates without a new calculation; missing verified collection timestamps yield unknown freshness. No new PAT, repository, infrastructure or permission expansion is part of the candidate.
- **Coverage accuracy:** observed-day numerators remain independent for views and clones, use the full eligible UTC-day filter denominator and distinguish available zero, partial and missing values. Existing row-based exports, public history and legacy v2 feeds with unknown coverage remain compatible.
- **Verified production:** 311/311 local tests, 15/15 pre-merge checks and 14/14 post-merge checks passed on the accepted candidate and integration. Run `52144334083`, attempt 1, passed operational acceptance. Current feed `latest` and overall remain Unknown because publication precedes that same attempt's completion; a separately verified predecessor appears as `lastVerified`. Historical 30-day rates remain unavailable because seven older manual runs lack sufficient attempt-specific eligibility evidence. No numerical rate is inferred.

## Compatibility and disclosure

Existing installations retain public `history.json` schema v1, the bounded live feed v2, existing target pins and `publishFrom` cutoffs. The v2 feed gains only the optional, allowlisted public health projection. Traffic values remain public only where the approved state is `available`; missing/partial observations are `null`, not zero. Operator evidence remains internal: no credentials, raw responses, logs, run/repository IDs, private configuration, evidence records, counts of targets or private coverage totals belong in the health projection. The existing `REPOPULSE_GITHUB_TOKEN` and `REPOPULSE_TARGETS_JSON` environment secrets and `REPOPULSE_ENABLED` repository variable remain in use. A state write discloses approved traffic permanently even if Pages does not deploy. The public history bound is 48 MiB and feed bound is 16 MiB.

## Production and rollback

The accepted production baseline is `be46d5f198f82885b2531c5b77f58f6cb4553bbe`. Its scheduled workflow remains enabled at `23 2 * * *` UTC. Do not change production configuration or initialize over existing state as part of release publication.

Post-merge CI and production acceptance passed as recorded above, and the owner closed P03-02. On a future failure, pause authorized writers/deployments, preserve the newest state and validated backup, reconcile observations newer than any backup, and revert compatible code only. Never reset, force-push, reinitialize or replay an old deployment; Pages withdrawal is separate and public Git history is not retractable. See [recovery](INSTALLATION.md#recovery-and-rollback) and [release process](RELEASE_PROCESS.md).

## Distribution inventory — publication pending

The owner authorized publication. Create tag `v0.1.3` on the verified final release commit. Generate `RepoPulse-v0.1.3.zip` from that tagged Git tree (not this working directory) and `SHA256SUMS.txt` containing its SHA-256. Inventory reusable source, workflows, dashboard, documentation, license and the synthetic demonstration feed. Exclude real metrics and `history.json` from `repopulse-state`, private approval configuration, credentials, logs, runtime evidence, local backups, verification output and temporary files. Verify archive extraction and checksum, upload both assets, then download and recheck their bytes against the tag before recording publication. A CI Pages artifact or GitHub-generated source archive is not this release asset.

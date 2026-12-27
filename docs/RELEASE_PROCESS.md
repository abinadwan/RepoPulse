# Release process

This is the release governance contract. [ROADMAP.md](ROADMAP.md) proposes scope, [BACKLOG.md](BACKLOG.md) tracks approved tasks, and [PROGRESS.md](PROGRESS.md) records verified checkpoints. Historical v0.1.1 evidence in [PROJECT_STATE.md](PROJECT_STATE.md) remains historical; a development merge, passing fixture, or draft note is not a published release. Use Semantic Versioning based on actual compatibility, not an automatic phase label; keep public history schema versions independent of product versions. Never advance the next planned release scope until the current release is published and independently verified, absent an explicit owner-approved exception.

## Mandatory sequence and separate approvals

1. Define the release scope, compatibility expectations and target version with the owner.
2. Implement only the approved development tasks on scoped branches.
3. Complete focused and full regression tests on the exact candidate.
4. Complete independent code and security review, resolving material findings.
5. Integrate each approved change into `develop/roadmap-vNext` with a separately approved guarded merge; record the development SHA.
6. Prepare consistent package version, changelog, release notes, README/installation guidance and version metadata without claiming publication.
7. Create a draft release-candidate PR from the verified development tree targeting `main`; inspect the complete development-to-main diff, including workflows.
8. Complete release-readiness verification: Node matrix, browsers, synthetic Pages, security audit, state/recovery, existing-installation compatibility, disclosure, migration/rollback, documentation, distribution inventory, hosted checks and production-trigger assessment. Record unverified operational gates explicitly.
9. Obtain explicit owner approval for the exact release PR head and production integration after reviewing readiness and any automatic effects of merging to `main`.
10. Merge only the approved release candidate to `main` with an expected-head guard; do not enable live collection as part of that approval.
11. Verify the resulting exact `main` SHA and post-merge CI before proceeding.
12. Obtain separate explicit owner authorization for the exact version tag, GitHub Release and asset publication. Integration approval never implies publication approval.
13. Create the approved version tag on the verified production commit and prepare the GitHub Release with approved notes; publication remains subject to the same explicit authorization.
14. Generate `RepoPulse-vX.Y.Z.zip` from the **exact approved tagged Git tree**, never a working directory, and `SHA256SUMS.txt` containing its SHA-256. Verify archive inventory/exclusions and checksum locally; upload both, publish the GitHub Release, and download/verify the published asset bytes and checksum against the tagged tree. A PR/CI Pages artifact is not a release asset. Do not include private configuration, real metrics, credentials, logs or temporary files; preserve the synthetic demo dataset.
15. Record the published version, exact tag/production SHA, release URL, asset digests, hosted/post-publication verification and residual activation gates in [PROGRESS.md](PROGRESS.md).
16. Only then begin the next approved development phase, unless the owner explicitly grants a scoped exception.

At each checkpoint record latest **published** version, target version, active phase/task, release scope, development and production SHAs, completed/pending gates, actual tests and independent review, blockers, publication status and the exact next authorized action. Mark planned targets and draft candidates distinctly from releases. Pause rather than bypass a failed gate; do not alter security settings to make CI pass.

## Planned versions (subject to compatibility review)

| Version | Planned scope |
| --- | --- |
| v0.1.1 | Published single-repository architecture |
| v0.1.2 | P01/P02: self-monitoring opt-in, collection reliability, state protection and recovery |
| v0.1.3 | P03: system health indicators |
| v0.1.4 | P04: installation and documentation improvements |
| v0.1.5 | P05: stability and security hardening |
| v0.2.0 | Expanded repository metrics |
| v0.3.0 | Dashboard and visualization improvements |
| v0.4.0 | Development activity analytics |
| v0.5.0 | Release and download analytics |
| v0.6.0 | Repository health analytics |
| v0.7.0 | Advanced analytics |
| v1.0.0 | Stable production milestone |

These are planning milestones, not publication claims or guaranteed SemVer classifications. Revise the target if compatibility or scope evidence requires it, with owner approval.

## v0.1.2 production and recovery boundary

The version's optional self-monitoring feature remains **disabled by default**. Releasing source does not authorize activation. Before any live activation separately verify effective collector PAT read-only grants, native writer authority, `main`/state branch and environment protections, exact public installation identity and approved disclosure dates, controlled backup custody and recovery readiness; obtain separate production activation authorization. Automated dashboard visits and checks may contaminate traffic counts; document that uncertainty. A merge to `main` triggers synthetic CI, but the existing scheduled/manual live workflow runs only on `main` when `REPOPULSE_ENABLED` is already `true`; verify current settings/configuration before production integration without exposing secrets. If it is enabled, the next scheduled/manual run may collect/deploy under previously configured approvals. Roll back code separately from observations: pause writers/deployments, preserve current state and backups, reconcile newer observations before a single approved compatible writer; never force, reset or auto-initialize history. Public Git disclosures cannot be recalled by revert.

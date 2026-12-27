# Install RepoPulse

One GitHub.com repository holds the reviewed source, public traffic history and GitHub Pages dashboard. For a preview without credentials, use the [synthetic demo](../README.md#quick-start).

**A state write publishes data even if Pages never deploys.** Approve permanent Git disclosure of the [stored fields](DATA_MODEL.md#public-traffic-history) before enabling collection or applying a migration. A private installation follows the same policy. If you already have historical records, use [offline migration](#offline-migration) or [upgrades](#upgrades), not `initialize`.

## Prepare the repository

1. Check your GitHub plan, Pages audience, Actions permissions and environment protections. GitHub Free supports Pages from public repositories. Private source requires an eligible plan and does not guarantee a private site. Leave live runs off if you cannot enforce these safeguards.
2. Create the installation's default branch `main` from reviewed source only, including the [workflow](../.github/workflows/live-pages.yml), synthetic fixture and [license](../LICENSE). Do not mirror history, copy other branches or create `repopulse-state` by hand. Never add private data or configuration to source.
3. Protect `main` with reviews and required checks. Restrict state writers, block force pushes and deletion of `repopulse-state`, and allow the workflow to create and advance it. Verify effective rules. Do not run competing writers or publishers.
4. Under **Settings → Pages → Build and deployment**, select **GitHub Actions**. Under **Settings → Environments**, restrict both `repopulse` and `github-pages` to the `main` branch only, not tags. Required reviewers also gate scheduled jobs.
5. Leave `REPOPULSE_ENABLED` unset or `false`. Follow [Configuration](CONFIGURATION.md) to set the two `repopulse` secrets: `REPOPULSE_GITHUB_TOKEN` and `REPOPULSE_TARGETS_JSON`. Verify each public target, ID and inclusive approval date. Do not add live secrets to CI or `github-pages`.

### Optional installation-repository traffic

Self-monitoring is disabled by default. Before approving the [explicit configuration](CONFIGURATION.md#target-approval), independently verify the installation's current public identity and numeric ID, its disclosure cutoff, the read-only collector PAT's Metadata/Administration reads without Contents access, and effective branch/ruleset protections. Protect `main` from unreviewed workflow changes; restrict the `repopulse` and `github-pages` environments to `main`, and restrict writers, force pushes and deletion for `repopulse-state`. The native `contents: write` token cannot be limited to one branch by its grant: source-level destination checks and reviewed rules are complementary, not proof against a compromised workflow. Do not activate with missing identity, authorization or protection evidence.

An Actions checkout and other automated Git fetches might contribute to GitHub's clone counters; the effect is unverified. Pages visits are not necessarily repository visits, while repository links might influence views. Treat reported counts and daily uniques as observed GitHub traffic, without estimating or subtracting automation.

## Operate opt-in live Pages

1. With owner approval, set the repository variable `REPOPULSE_ENABLED=true`. This enables both manual runs and the daily **02:23 UTC** schedule (`23 2 * * *`) in **RepoPulse**. Runs may start late. The separate **CI —** workflows are not live publishers.
2. **Fresh installation with no history only:** choose **Actions → RepoPulse → Run workflow**, select `main` and mode `initialize`. Verify the new `repopulse-state` branch contains only `history.json` with an empty repository map. This creates state once without collecting or deploying. If a scheduled run arrives first, it cannot initialize missing history.
3. Run `collect` manually on `main`. This is a live write, not a preview. Verify the state revision and permitted public records. Approve any pending deployment only if still authorized. A successful save does not guarantee publication.
4. Check the Pages URL, feed digest, freshness, approved labels and dates, daily counts and coverage. Verify that no private data appears in either history or Pages. Confirm the next unattended collection and deployment. Monitor token expiry and growth of both `history.json` (48 MiB) and `feed.json` (16 MiB). Plan and test annual sharding before reaching capacity; it is not automatic.

## Offline migration

Use the [migration tool](../src/automation/migrate.mjs) on a trusted machine, not CI. Dry run is offline. **`--apply` checks live public metadata and can permanently publish approved traffic to Git.** Neither mode collects fresh traffic or deploys Pages.

**The source `identity.private` flag records only the latest observed visibility, not visibility on each traffic date.** Independently verify every period authorized for permanent public disclosure. Set `publishFrom` after the last unapproved or uncertain UTC day. A single cutoff cannot exclude gaps within an approved range. If you cannot establish a safe range, omit that target.

1. During an authorized cutover window, stop previous writers and deployments, cancel pending jobs and wait for active runs to finish. Keep the new workflow disabled. Record identities and revisions privately. Verify a protected backup of the final snapshot and keep the original intact.
2. Outside the checkout, place an immutable copy of the legacy `schemaVersion: 1`, `datasetKind: "private"` JSON history and a reviewed [targets document](CONFIGURATION.md#target-approval). Use regular UTF-8 files in a private directory under your control. Verify the snapshot against the recorded source revision. Never upload either input to Git, logs, artifacts or Pages.
3. Review every approved ID and date, including periods before visibility or ownership changes. Only eligible views, clones, daily uniques, states and observation timestamps move to the approved public label and numeric pin. Disabled, omitted and private-source targets, earlier dates and other metrics are not part of this projection. Keep the private source for recovery. Do not proceed if the eligible set differs from what the owner expects.
4. With Node.js 24.21.0 or 26.14.0 LTS in the reviewed source root, substitute your protected paths and run without credentials:

   ```sh
   node src/automation/migrate.mjs /secure/history.json /secure/targets.json
   ```

   Require a successful dry run, validation and matching eligible totals. Compare date coverage, gaps, partial observations, explicit zeros and finalized counts privately. A dry run does not establish current visibility or destination access.
5. **Only after explicit approval to publish**, verify the installation again. Supply temporary environment values securely, never on the command line or in shell history: `GITHUB_REPOSITORY` (installation `owner/repo`), `GITHUB_REPOSITORY_ID` (decimal REST ID) and `GITHUB_TOKEN` (short-lived, Contents read/write limited to the installation, Metadata read including current public target identities). Do not use the target PAT. Apply the same unchanged inputs:

   ```sh
   node src/automation/migrate.mjs /secure/history.json /secure/targets.json --apply
   ```

6. Require verified readback of the approved projection and matching eligible traffic totals. The import creates state, never merges or replaces it. An exact replay may report `already_imported`; later collection can cause a mismatch. Stop and inspect unexpected state. Clear temporary values and revoke the migration credential.
7. **Cut over only with owner approval.** Verify the saved revision, backups, branch protections and final approvals. Enable and verify manual `collect` as above, skipping initialization. Keep old writers disabled. Verify the next unattended cycle before requesting approval to retire obsolete storage, dispatch and cross-repository feed credentials.

## Upgrades

Pause runs, wait for writers to stop and verify backups. Review the [changelog](../CHANGELOG.md), current [v0.1.3 candidate notes](RELEASE-v0.1.3.md) and [release process](RELEASE_PROCESS.md); confirm existing-installation compatibility before updating source and workflow together. Public history remains schema v1; the candidate extends the public v2 feed with only approved optional operational health fields and preserves legacy unknown-coverage semantics. Existing self-monitoring stays opt-in: no new target or permission is authorized. Preserve the exact state branch, ancestry and target pins; never initialize over historical data. Source integration, live activation and distribution require separate approvals. Before integration, note that a pre-existing `REPOPULSE_ENABLED=true` can run the new code at the next scheduled collection; arrange an explicitly authorized pause or controlled window, record the latest validated state and controlled backup, confirm effective grants, and let active writers settle. This guidance does not authorize a settings change or a live run.

## Recovery and rollback

- **Stop changes.** Set `REPOPULSE_ENABLED=false`, cancel pending jobs and wait for active runs. A failure can leave the last site online. For unauthorized disclosure, take Pages offline separately and follow the [security model](SECURITY_MODEL.md). Reverting code does not retract Git history.
- **Preserve evidence.** Check whether state advanced even on failure. Back up the latest state branch and ancestry with the repository ID and verified revision. Never clear, force-overwrite or initialize missing or corrupt history.
- **Diagnose before retrying.** Use the CLI failure stage to locate the boundary: `preflight`, `collection-identity`, `collect-and-persist`, `feed-output`, or `pages-recheck`. Check environment rules, token expiry, IDs, public visibility, date approvals, API limits and storage capacity. If optional historical health is unavailable, collection uses the existing conservative fallback. Resolve any mandatory failure, then start a fresh authorized collection rather than retrying an old deployment.
- **Roll back code, not observations.** Restore reviewed code only if compatible with the current state. Otherwise pause all writers, validate backups offline and reconcile any newer observations before an explicitly approved restore with a single compatible writer. Do not restart the legacy writer against an outdated snapshot.
- **Withdraw self-monitoring without resetting history.** Pause runs and wait for active writers before setting `selfMonitoring` to `false` or removing it and disabling the own target in the private approval configuration. Review any other enabled targets before resuming; if none remain, keep runs disabled. Existing own-target state, Git revisions, artifacts, exports and cached Pages output may persist. Changing the cutoff or reverting code cannot recall public disclosure; take Pages offline separately if required.
- **Rehearse recovery offline before an authorized restore.** With writers paused, record the installation repository's numeric ID and exact current `repopulse-state` commit; preserve a controlled copy of the branch ancestry and validated canonical `history.json` bytes, not only the Pages artifact. On synthetic fixtures, simulate an interrupted blob/tree/commit, a lost response after a ref update, and simultaneous writers. Re-read the live ref and validated contents after each failure: an orphan object is not a new state, while a lost response may have committed successfully. A retry against the verified current revision must be idempotent; a stale revision or backup that omits a newer observation must be rejected. Do not auto-initialize, force-push, reset history, publish from an unverified snapshot or replay an old deployment. Only an owner-approved single compatible writer may restore a backup after reconciling all newer valid observations and checking the exact ref/readback; retain the pre-restoration backup and verify the resulting state and site separately. Never attach private approval configuration or credentials to recovery artifacts.

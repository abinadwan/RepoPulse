# Install RepoPulse

Use one repository on GitHub.com for reviewed source, encrypted history and a GitHub Pages dashboard. For a local preview without credentials, use the [synthetic demo](../README.md#quick-start).

**Already collecting?** Pause existing writers and deployments before changing anything. For a private v1 snapshot, use [offline migration](#offline-migration) instead of `initialize`. For an existing encrypted installation, preserve its state and key and follow [upgrades](#upgrades).

## Prepare the repository

1. **Check the audience and plan.** GitHub Free supports Pages from public repositories. Private repositories require an eligible plan and organization policy. Private source does not guarantee private Pages. Check site visibility, Actions permissions and availability of environment protections before proceeding. Treat the entire feed and Pages artifact as public. If you cannot enforce the restrictions below or approve disclosure, leave live runs off.
2. As owner, create the installation's default branch `main` from reviewed source only, including the [workflow](../.github/workflows/live-pages.yml), synthetic fixture and [license](../LICENSE). Do not mirror a repository, copy its history or branches, or create `repopulse-state` by hand. Keep real data and configuration out of source.
3. Allow only trusted maintainers to change code, workflows, settings or deployments. Protect `main` with required checks and review. Block force pushes and deletion of `repopulse-state` while allowing the workflow to create and advance it. Verify effective rules and Actions permissions. Disable competing writers and publishers.
4. Under **Settings → Pages → Build and deployment**, choose **GitHub Actions**. Under **Settings → Environments**, restrict **both** `repopulse` and `github-pages` to deployments from the `main` branch only, not tags. Configure required reviewers as appropriate. A required review also gates scheduled jobs.
5. Leave the repository variable `REPOPULSE_ENABLED` unset or `false`. Follow [Configuration](CONFIGURATION.md) to prepare the three `repopulse` secrets, verify target permissions and approval dates, and back up the key. Do not add live secrets to CI or `github-pages`.

## Operate opt-in live Pages

1. When the owner approves live operation, set the repository variable `REPOPULSE_ENABLED=true`. This also enables the daily **02:23 UTC** schedule. Runs may start late.
2. **New installation with no history only:** choose **Actions → RepoPulse → Run workflow**, select `main`, choose mode `initialize` and approve the job if required. Verify the new `repopulse-state` branch contains only `history.enc`. This creates empty encrypted state without collecting or deploying. Never initialize to repair a failure.
3. On `main`, run mode `collect` manually. This is a live collection and deployment, not a preview. Scheduled runs also collect and never initialize. Check the state revision privately, review the run and approve any pending deployment only if still authorized.
4. Verify the deployment succeeded. Check the Pages URL and `feed.json` for freshness, approved public labels and dates, daily counts and coverage. Confirm that no private records appear. Monitor scheduled runs, approvals, token expiry, history growth and site freshness. A successful save does not guarantee publication.

## Offline migration

Use the [migration tool](../src/automation/migrate.mjs) on a trusted machine, not CI. The dry run is offline. **Only `--apply` contacts GitHub and can write encrypted state.** It does not collect from targets or deploy Pages.

1. Stop all writers and deployments, cancel pending jobs and wait for active runs to finish. Keep the new workflow disabled. Record source and destination identities, code and last good history revisions privately. Verify a protected backup and keep the original intact.
2. In a private directory outside the checkout, place a trusted, immutable copy of the final `schemaVersion: 1`, `datasetKind: "private"` JSON history (up to 16 MiB) and a reviewed [targets document](CONFIGURATION.md#target-approval) (up to 64 KiB). Use regular UTF-8 files without links, under directories only you control. Verify the snapshot against the recorded source revision. Never upload either file to Git, logs, artifacts or Pages.
3. Approve the **complete** import selection. Each enabled `expectedId` must exist in the snapshot. Disabled and omitted IDs are not imported. Matching uses the stable ID, not the old name. All normalized records for selected IDs are retained, including dates before `publishFrom`. Check publication dates separately.
4. With Node.js 24.21.0 or 26.14.0 LTS in the reviewed source root, substitute your protected paths and run without credentials:

   ```sh
   node src/automation/migrate.mjs /secure/history.json /secure/targets.json
   ```

   Require `dry_run`, `validation: passed` and `totals: matched`. This checks the selected records and finalized view and clone totals locally, not live identities or destination access.
5. **Only after explicit approval to write**, verify the destination again. Provide these temporary process environment values securely, never as command-line arguments or in shell history: `GITHUB_REPOSITORY` (installation `owner/repo`), `GITHUB_REPOSITORY_ID` (its decimal REST ID), `REPOPULSE_HISTORY_KEY` (the backed-up installation key), and `GITHUB_TOKEN` (short-lived credential limited to this installation, Metadata read and Contents read/write). Do not use the target PAT. Apply the same unchanged inputs:

   ```sh
   node src/automation/migrate.mjs /secure/history.json /secure/targets.json --apply
   ```

6. Require `imported` and `verification: passed`. The tool reads back the new revision, decrypts it and compares selected records and totals to the snapshot. An existing branch is never merged or replaced. Only an exact match of the selected IDs and normalized records returns `already_imported`; even a later collection can cause a mismatch. Investigate unexpected state or any failure before proceeding. Clear temporary values and revoke the migration credential.
7. **Cut over only with owner approval.** Verify the encrypted revision, backup, environment protections and final target approvals. Enable and verify one manual `collect` as above, skipping initialization. Keep old writers disabled. Verify the next unattended collection and deployment, including the published digest and rendered metrics. Only then, with owner approval, retire obsolete storage, dispatch and cross-repository feed credentials. Retain protected recovery copies under your retention policy.

## Upgrades

Pause runs, wait for writers to stop and verify backups. Review the [changelog](../CHANGELOG.md), test with synthetic data and confirm state compatibility before updating source and workflow together. Preserve `repopulse-state`, the matching key and target pins. Verify one approved manual collection before resuming normal operation. Never initialize again.

## Recovery and rollback

- **Stop changes.** Set `REPOPULSE_ENABLED` to `false`, cancel pending runs and check active jobs. A failed or skipped deployment can leave the last site online. For unwanted exposure, take Pages offline separately, restrict artifact access and follow the [security model](SECURITY_MODEL.md). Cached copies can persist.
- **Preserve evidence privately.** Check whether the state advanced even on failure. Back up the latest encrypted branch with its commit ancestry, repository ID and revision. Keep the matching key separately. Do not clear, force-overwrite or initialize missing or corrupt history.
- **Diagnose before retrying.** Check branch and environment rules, key, token expiry, target access, IDs, names, dates and API limits. Missing or inaccessible enabled targets prevent success. For stale approvals, changed revisions or transient errors, resolve the cause and start a fresh authorized collection, not a stale deployment.
- **Roll back code, not observations.** Restore reviewed code only if it reads the current state safely. Otherwise keep writers paused, validate a trusted backup offline and reconcile newer observations before an explicitly approved restore with one compatible writer. Never copy an old ciphertext into a new commit. Without the matching key or another recoverable backup, history may be lost.

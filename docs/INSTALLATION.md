# Install a private RepoPulse instance

Use this guide for manual collection on GitHub.com. For a credential-free preview, use the [synthetic demo](../README.md) instead. Already collecting? [Upgrade in place](#upgrade-in-place) without initializing storage again.

## Prepare two private repositories

1. **Source:** Copy the reviewed source, synthetic dashboard feed and [MIT license](../LICENSE) into a private repository. Put the [Private instance collection workflow](../.github/workflows/private-installation.yml) on its default branch. Restrict who can change code and workflows or run jobs with secrets. GitHub Actions must be available; the workflow installs and checks Node.js 24.21.0 LTS on Ubuntu.
2. **Check for other writers before adding secrets.** If your checkout includes `p05-collect.yml`, omit it from the copy or disable it. That separate scheduled workflow uses the same secret names, checks out a different revision and does not honor the private instance opt-in. Do not reuse another installation's credentials or storage.
3. **Storage:** Create a separate private, unarchived repository. On its default branch, commit a root file named `history.json` with the following contents **once, for new storage only**:

```json
{"schemaVersion":1,"datasetKind":"private","repositories":{}}
```

Never replace an existing history with this example. Keep history, imports, backups and logs out of the source repository, dashboard feed, Pages and build artifacts. Private collection does not deploy a dashboard. See the [security model](SECURITY_MODEL.md) for trust boundaries and recovery.

## Configure GitHub Actions

In the **source** repository, open **Settings → Secrets and variables → Actions**. Leave collection disabled while configuring access. Use authorized repository metadata for all IDs: the positive decimal REST `id`, not `node_id`. The values below are synthetic.

### Repository variables

| Name | Example | Requirement |
| --- | --- | --- |
| `REPOPULSE_STORAGE_REPOSITORY` | `example-owner/private-history` | Exact storage `full_name`, including case |
| `REPOPULSE_STORAGE_REPOSITORY_ID` | `987654321` | Storage repository ID, digits only, no leading zeros |
| `REPOPULSE_STORAGE_BRANCH` | `main` | Existing storage default branch, not a `refs/` name |
| `REPOPULSE_PRIVATE_INSTANCE_ENABLED` | `false` | Set to `true` only when ready for an authorized run |

### Repository secrets

| Name | Contents and minimum repository permissions |
| --- | --- |
| `REPOPULSE_GITHUB_TOKEN` | Fine-grained personal access token for monitored repositories only. Metadata **read**, Administration **read** for traffic, Contents **read** for releases and assets. |
| `REPOPULSE_STORAGE_TOKEN` | Different fine-grained personal access token for storage only. Metadata **read**, Contents **read/write**. |
| `REPOPULSE_TARGETS_JSON` | JSON text, not a path. Replace the synthetic example below privately. |

The collector sends only GET requests to monitored repositories. GitHub traffic requires push access for the underlying actor, **not write permissions on the collection token**. Preflight rejects identical tokens but cannot verify their effective grants. Check both scopes, selected repositories and expiration dates separately. See [API permissions and limits](API_CONTRACTS.md).

```json
{
  "schemaVersion": 1,
  "repositories": [
    { "owner": "example-owner", "repo": "example-repo", "expectedId": "123456789", "enabled": true }
  ]
}
```

Use only the fields shown. Quote each target's `expectedId` as a decimal string without leading zeros. Include at least one enabled target and at most 100 entries, counting disabled ones. Neither IDs nor case-insensitive `owner/repo` pairs may repeat. Keep the JSON within the 48 KB Actions secret limit; the runner's separate 64 KiB input limit does not increase that allowance. Start small: all targets share the collector's 400-attempt, 180-second budget.

## Run and verify

1. After approving targets, credentials and storage, set `REPOPULSE_PRIVATE_INSTANCE_ENABLED` to `true` in the private source repository.
2. Under **Actions → Private instance collection → Run workflow**, select the source default branch and check `confirm_live`. This authorizes collection and a possible storage write, not a dry run. This workflow has no schedule.
3. Check the redacted operation totals and storage revision privately. `available` (exit 0) means no operations were partial or unavailable. Unchanged history need not create a commit. Set the opt-in back to `false` to prevent further manual collection through this workflow.

The runner restores a validated private history blob from a pinned branch revision and checks its SHA. It rechecks storage identity before saving and uses the restored blob SHA to guard updates. The workflow creates a fresh, empty, writable temporary directory for each run. Never use a checkout, shared directory or backup location for runner-local history.

## Upgrade in place

1. Pause **all** writers and wait for running jobs to finish. Record code and storage revisions privately and verify a private backup of history.
2. Review the [changelog](../CHANGELOG.md), runtime, workflows and history schema. Test the candidate with synthetic data first. If migration is required, validate it on a protected copy. Stop if compatibility or the migration path is unclear.
3. Update the source and workflow together. Preserve the existing destination, target pins and authorized credentials. Verify every retained writer passes all three storage variables to the runner. Keep incompatible or competing writers disabled. **Do not initialize history again.**
4. With separate authorization, perform one controlled run. Check the result and compare storage revisions for retained history and expected changes before resuming. Roll code back only if it understands the current schema. Otherwise keep writers paused and plan an approved recovery that accounts for observations since the backup.

## Troubleshooting

Keep diagnostics private. Never print secrets, raw responses or target lists. Runner failures report a stage and code with exit 1; `incomplete` is a separate result.

| Symptom | What to check |
| --- | --- |
| Workflow missing or job skipped | Confirm Actions is enabled, the manual workflow is on the private source's default branch, that branch is selected, the opt-in is `true` and `confirm_live` is checked. |
| `preflight` | Check all three secrets, distinct token values, target JSON, storage variables and directory access. Storage has not been contacted. |
| `restore_failed` | Verify storage access, exact identity, private visibility, archive status, default branch and valid private `history.json` (maximum 16 MiB). Investigate missing or corrupt history; do not reset it. |
| `collection_failed` | Collection stopped before remote save. Check runner-local storage and history compatibility. Preserve the last good revision. |
| `incomplete` (exit 2) | The save step already succeeded. Inspect the redacted totals and private revision before retrying. Check target IDs, token and actor access, quotas and request budgets. Missing traffic or no visible uploaded assets does not establish zero activity. |
| `save_failed` | Check storage access, branch rules, identity and competing writers. Inspect the current private revision before retrying with a fresh restore. Never force an overwrite. |

## Operate opt-in live Pages

Merge the public application PR first. That removes automatic synthetic deployment, leaving the current Pages site in place. After the public branch checks pass, merge the private collection workflow PR. The exporter is dormant until separately authorized and enabled. Keep the existing pinned collector, schedule, collection credentials, target configuration, and private history destination.

### Minimum credentials and controls

| Location | Configuration |
| --- | --- |
| Private repository | `REPOPULSE_EXPORT_APP_REVISION` variable with the reviewed full public commit SHA reachable from `main`. `REPOPULSE_FEED_DISPATCH_TOKEN` secret with fine-grained Actions write and implicit Metadata read, restricted to the public application repository. |
| Private repository | `REPOPULSE_PUBLIC_EXPORT_ENABLED` variable, initially unset or false. Enable only after both PRs and a separate production authorization. |
| Public repository | `REPOPULSE_PUBLISHER_ACTOR_ID` repo variable with the numeric REST user ID of the dedicated identity owning the dispatch token. Set `REPOPULSE_LIVE_ENABLED` to true only after separate production approval. |
| Public `repopulse-feed` environment | Restrict deployments to `main`. Configure masked `REPOPULSE_FEED_SOURCE` and `REPOPULSE_FEED_SOURCE_ID` secrets with the verified private source slug and numeric repository ID. Set `REPOPULSE_FEED_READ_TOKEN` to a separate fine-grained Actions read token with implicit Metadata read, scoped to the private source. Grant no Contents, Secrets, or write permission. |
| Public `github-pages` environment | Keep the existing Pages URL, Actions source, review controls and main-only restriction. Configure the same source identifiers and a distinct expiring Actions-read credential under the same three environment secret names as above for post-approval verification. Never use repository-wide secrets for these values. |

Use expiring credentials and dedicated identities where supported. The feed-read token can read Actions metadata, artifacts and logs in the selected private repository. GitHub does not scope it to one artifact. Restrict what the private repository's workflows log and upload, and keep the token only in the main-restricted environment. The dispatch token can administer Actions runs in the selected public repository, so keep it private and scoped to that one repository. Rotate each independently, verify its replacement under separately authorized operation, then revoke the previous token. Collection and storage credentials remain private and are never copied to either publishing credential.

### Preflight and monitoring

Before enabling either switch, verify the effective rules for both main branches, who can change the private workflow or exporter pin, and both public environment restrictions. Only trusted workflows on reviewed main may access either read credential. Confirm required checks and reviews; do not weaken protection to get a green run. Treat every eligible target's historical public projection as a disclosure decision, including days before it became public. If that is not intended, leave export off.

Check the daily producer and consumer separately: dispatch acceptance does not mean deployment succeeded. Investigate a missing run, skipped job, pending approval or unchanged timestamp before the 48-hour freshness limit. After approval the consumer downloads the same artifact again, checks its digest, age and current visibility, and verifies the latest producer immediately before deployment. These checks cannot lock GitHub visibility or prevent changes after verification. Reject obsolete approvals and cancel pending deployments under incident authorization; disabling variables alone may not stop queued runs. For a suspected leak, restrict access, revoke affected tokens, review artifact and log exposure privately, and record only redacted evidence. Never paste history, configuration or signed download URLs into public issues.

### Verify and recover

After explicit live authorization, let the next scheduled collection complete or run the private workflow with its existing manual confirmation. Check successful save, export and artifact creation before confirming the public run. Verify the source run and attempt, artifact SHA-256, and published feed freshness and fields. With an authenticated account if needed for workflow evidence, verify every published repository is currently public. Open the public Pages URL in both locales and colors. Confirm daily totals and daily uniques are distinct, and that missing and partial observations remain distinct from zero.

A failed collection, invalid candidate, disallowed caller, superseded producer run, or failed deployment keeps the last successful site. Repair the underlying failure, then use a fresh authorized collection. The most recent successful private run is the only eligible source. Disable both opt-ins to pause updates. For emergency rollback or visibility removal, use a separately approved, reviewed replacement deployment or remove Pages access through authorized settings. Cached or copied public data may survive removal. Never reinitialize or roll back private history to roll back the presentation layer.

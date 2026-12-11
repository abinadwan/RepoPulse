# RepoPulse

Your repositories. Your metrics. Your pulse.

RepoPulse is a planned open-source, privacy-first GitHub analytics dashboard with historical metrics, multi-repository tracking, and automated data collection. No servers. No subscriptions. Your data, your control.

**Status:** In development for v0.1.0. The synthetic dashboard and private scheduled collection have been verified; public deployment and release are not authorized. See [roadmap](ROADMAP.md), [requirements](docs/REQUIREMENTS.md), and [project state](docs/PROJECT_STATE.md).

## Try the synthetic demo

Use Node.js 24.21.0 LTS or 26.14.0 LTS. From the source checkout, run `node dashboard/preview.mjs` and open `http://127.0.0.1:4173/`. No credentials, dependency installation, or GitHub API access are needed. If the port is occupied, pass a different port, for example `node dashboard/preview.mjs 4174`. Stop the preview with Ctrl+C. Leave the checked-in synthetic feed unchanged; do not substitute a private history file.

The source is MIT-licensed. Real analytics belong in a separate private instance, never in the public template.

## Use the source as a template

This checkout supports the credential-free demo above. There is no released installer or public deployment in this checkout. A reusable template should contain only source and synthetic data: keep `dashboard/feed.json` synthetic, preserve the MIT license, and exclude private target lists, credentials, history, backups, logs and imports. Check tracked files and Git history before sharing a copy; an ignore rule does not remove previously tracked data. The Pages build is synthetic-only, not a way to host private analytics.

## Private collection: prerequisites and current limits

Create a private source repository and a separate private, unarchived storage repository. Initialize the storage repository's default branch once with a root `history.json` containing `{"schemaVersion":1,"datasetKind":"private","repositories":{}}`. Commit it only in the storage repository. Never replace an existing history file with this initial value.

In the private source repository, set the Actions variables `REPOPULSE_STORAGE_REPOSITORY` (GitHub `owner/repo`, with the same spelling as `full_name` in repository metadata), `REPOPULSE_STORAGE_REPOSITORY_ID` (the numeric REST API `id`, not the GraphQL node ID), and `REPOPULSE_STORAGE_BRANCH` (the existing default branch name, such as `main`; names starting with `refs/` are not supported). These bind storage to the intended repository; keep them stable during upgrades. Do not grant a template copy access to the maintainer's storage.

The private runner expects three repository Actions secrets in the source repository:

| Secret | Contents and minimum scope |
| --- | --- |
| `REPOPULSE_GITHUB_TOKEN` | Fine-grained PAT limited to monitored repositories: Metadata **read**, Administration **read** for traffic, and Contents **read** for releases and assets. GitHub traffic also requires write/push access for the underlying actor; that is not a reason to grant the token write permissions. The collector only sends GET requests to monitored repositories. |
| `REPOPULSE_STORAGE_TOKEN` | A different fine-grained PAT limited to the private storage repository: Metadata **read** and Contents **read/write**. Do not give this token access to monitored repositories. |
| `REPOPULSE_TARGETS_JSON` | Private target configuration as JSON text, not a file path. Use the real `id` from authorized GitHub repository metadata as `expectedId`, encoded as a decimal string. |

Synthetic configuration example (replace the placeholders privately, never in the template):

```json
{
  "schemaVersion": 1,
  "repositories": [
    { "owner": "example-owner", "repo": "example-repo", "expectedId": "123456789", "enabled": true }
  ]
}
```

Use at least one enabled entry, at most 100 entries, no duplicate names or IDs, and keep the JSON within the GitHub Actions individual secret limit (48 KB). The standalone runner separately rejects inputs over 64 KiB. See the [API contracts](docs/API_CONTRACTS.md) for endpoint permissions and limits. The runner restores history to an existing, empty, writable runner-local directory before collecting; it validates the restored blob and uses its SHA to guard updates. Do not use a source checkout, shared directory or backup directory as the runner's history directory.

Enable `REPOPULSE_PRIVATE_INSTANCE_ENABLED` with the value `true` only in the new private source repository. From Actions, run **Private instance collection** on that repository's default branch with `confirm_live` selected. This workflow has no schedule and does not publish Pages. Verify the redacted job result and storage revision privately; keep the job disabled until you have approved the targets and both credential scopes.

## Upgrade an existing authorized private instance

1. Pause collection and wait for any writer to finish. Record the current code and storage revisions privately and retain a verified private backup of the existing history. Keep secrets and backup data out of source control and build artifacts.
2. Review the candidate's [changelog](CHANGELOG.md), runtime requirements, workflow changes and history-schema compatibility. Test the candidate against synthetic data first. If a schema migration is needed, validate it against a protected copy before touching live history. If compatibility or a supported migration path is unclear, stop; do not reset history or overwrite it with an empty store.
3. Configure the three storage variables for the existing destination and verify every retained writer passes them to the new runner. Keep any legacy writer that does not pass these variables disabled while verifying the replacement. Preserve the existing history and credentials; do not repeat initialization. With separate authorization, validate a controlled run before resuming collection: check the redacted result and confirm prior history is retained and only expected changes were saved. A rollback to earlier code is safe only if it can read the current schema. If not, keep collection paused and use an explicitly approved recovery plan that accounts for any observations collected since the backup.

## Troubleshoot private collection

- **Workflow missing or job skipped:** GitHub requires the manual workflow on the default branch to make `workflow_dispatch` available. Confirm the source is private, select its default branch, check the opt-in variable, and explicitly confirm the run. Do not bypass those guards.
- **`preflight` failure:** Check that all three secrets are available to the authorized run, the two tokens are distinct, the JSON passes the rules above, and the temporary directory is usable. Do not print secret values or copy raw logs into a public issue.
- **`restore_failed`:** Check the storage token's access, the pinned repository identity and visibility, the default branch, and the presence of valid private history. Missing or invalid history is not a cue to initialize over existing data.
- **`incomplete` (exit 2):** The runner saves before reporting an incomplete collection; history may already have changed. Review the redacted summary. Check token access and actor eligibility, GitHub rate limits, and target ID pins as applicable. No visible uploaded assets or inaccessible traffic is not proof of zero activity.
- **`save_failed`:** Check storage permissions, branch rules and concurrent writes. Inspect the current private revision before retrying with a fresh restore; never force an overwrite. The runner reports fatal failures with exit 1.

# Configuration

Configure the installation repository on GitHub.com. Leave live runs disabled until you have reviewed [installation and migration](INSTALLATION.md). The [local demo](../README.md#quick-start) and synthetic CI need none of these settings.

## One repository variable

Under **Settings → Secrets and variables → Actions → Variables**, add `REPOPULSE_ENABLED`. Set it to `true` only when ready for both manual runs and the daily schedule. Leave it unset or set it to `false` to pause new runs. Check queued and active runs separately.

## Two environment secrets

Under **Settings → Environments → repopulse**, restrict deployments to the `main` branch and add these secrets. Do not put them at repository scope, in `github-pages`, in CI or in the checkout.

| Secret | Value |
| --- | --- |
| `REPOPULSE_TARGETS_JSON` | The private JSON document below, not a file path. Keep it within GitHub's 48 KB secret limit. |
| `REPOPULSE_GITHUB_TOKEN` | One expiring, fine-grained personal access token (PAT) restricted to the selected public targets. Grant **read-only** Metadata for identity and visibility, and Administration for traffic. No Contents grant. |

The PAT's account needs push access to view traffic, but the **token must not have write access**. Check organization approval, expiration and selected repositories. One fine-grained PAT covers one resource owner. Choose targets the same token can read. See [API contracts](API_CONTRACTS.md). GitHub supplies the workflow's `GITHUB_TOKEN` automatically. No storage PAT, deployment PAT or history key is needed for normal operation. [Migration](INSTALLATION.md#offline-migration) uses a temporary credential only for the authorized apply step.

## Target approval

**Enabling a target authorizes permanent public disclosure in Git, not just on Pages.** This includes its numeric ID, public name, eligible daily views and clones, daily uniques, coverage states, partial values and observation timestamps. Use the same approval standard for a private installation. If you cannot authorize this, leave the target out. Replace the synthetic example privately using only the fields shown.

By default, the installation repository remains excluded from enabled targets by both numeric ID and name. To monitor it, obtain explicit approval for permanent public disclosure and add root-level `"selfMonitoring": true` to the private targets JSON. The single enabled own target must pin both the installation's exact current `owner/repo` and numeric REST ID (`GITHUB_REPOSITORY` and `GITHUB_REPOSITORY_ID` in the workflow). A partial match, duplicate, missing opt-in or changed identity fails closed. Omit this field (or use `false`) for ordinary external targets. Do not add the approval document to Git; the existing `REPOPULSE_TARGETS_JSON` environment secret carries it. No new token or workflow variable is required.

```json
{
  "schemaVersion": 1,
  "repositories": [
    {
      "owner": "example-org",
      "repo": "example-app",
      "expectedId": "123456789",
      "enabled": true,
      "publishFrom": "2026-01-15"
    }
  ]
}
```

- Use the current `owner` and `repo` from authenticated GitHub metadata (`full_name`). Pin the REST `id`, not `node_id`, as a quoted positive decimal safe integer without leading zeros. Recheck the ID before approving any rename or transfer. Never substitute a new repository at a reused name.
- `enabled` is a boolean. Enable at least one public target. Across at most 100 entries, including disabled ones, IDs and case-insensitive `owner/repo` pairs must be unique. Duplicate JSON keys are invalid. Start small and monitor API limits.
- `selfMonitoring` is an optional root-level boolean, not a target field. `true` requires exactly one enabled own target; it does not waive public visibility or the per-target `publishFrom` approval date. Disabling it prevents further own-target collection, without deleting previously published history.
- **Every entry**, even a disabled one, needs a real `publishFrom` date (`YYYY-MM-DD`, UTC, inclusive). The boundary applies to the traffic date, not the collection time. In the example, January 15 is eligible for new storage and display; January 14 is not.

Review imported and backfilled dates, including any prior private periods. The source `identity.private` flag reflects only the latest recorded visibility, not each day's visibility. Set `publishFrom` after every period not independently approved for permanent public disclosure. If uncertain, omit the target. Moving a cutoff earlier can expose more history. Disabling a target or moving its cutoff later limits new writes and future Pages output; it **does not delete previously approved records** from `history.json`, Git revisions or copies.

Pause new runs, cancel queued and pending jobs and wait for active runs to stop before changing approvals. Review the revised configuration and run a fresh authorized collection. A failed run can leave the previous site online. If all approvals are withdrawn, keep live runs off and take Pages offline separately. See [recovery and rollback](INSTALLATION.md#recovery-and-rollback).

The collector PAT needs only Metadata and Administration **read**, with no Contents grant, even for the installation target. Its account must be allowed to read traffic; never use the installation's native writer token as that PAT. The workflow's native `contents: write` is repository-wide, not branch-scoped; reviewed workflow code writes only `repopulse-state`, but effective `main` and state branch/ruleset protections, restricted environments and trusted reviewers must be verified separately before activating self-monitoring. Automated Actions checkouts or other Git fetches might affect reported clone traffic; GitHub's treatment of automation is not established here. Do not subtract estimated traffic. Dashboard visitors and links might also influence repository visits. Public state commits and artifacts cannot be recalled by disabling the option.

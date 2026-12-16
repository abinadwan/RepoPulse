# Configuration

Configure the installation repository on GitHub.com. Leave live runs disabled until you have reviewed [installation and migration](INSTALLATION.md). The [local demo](../README.md#quick-start) and synthetic CI need none of these settings.

## One repository variable

Under **Settings → Secrets and variables → Actions → Variables**, add `REPOPULSE_ENABLED`. Set it to `true` only when ready for both manual runs and the daily schedule. Leave it unset or set it to `false` to pause new runs. Check queued and active runs separately.

## Three environment secrets

Under **Settings → Environments → repopulse**, restrict deployments to the `main` branch and add these secrets. Do not put them at repository scope, in `github-pages`, in CI or in the checkout.

| Secret | Value |
| --- | --- |
| `REPOPULSE_TARGETS_JSON` | The private JSON document below, not a file path. Keep it within GitHub's 48 KB secret limit. |
| `REPOPULSE_HISTORY_KEY` | Generate 32 cryptographically random bytes once per installation. Encode as standard Base64 (44 characters, including the final `=`; no whitespace). Back it up separately before first use. |
| `REPOPULSE_GITHUB_TOKEN` | One expiring, fine-grained personal access token (PAT) restricted to the selected targets. Grant **read-only** Metadata, Administration (traffic) and Contents (releases and assets). |

The PAT's account needs push access to view traffic, but the **token must not have write access**. Check organization approval, expiration and selected repositories. One fine-grained PAT covers one resource owner. Choose targets the same token can read. See [API contracts](API_CONTRACTS.md). GitHub supplies the workflow's `GITHUB_TOKEN` automatically. No storage or deployment PAT is needed.

## Target approval

Replace this synthetic example privately. Use only the fields shown.

Do not monitor the installation repository itself. Its numeric ID and name are excluded from enabled targets because the state writer must never write to a monitored repository.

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
- `enabled` is a boolean. Enable at least one target. Across at most 100 entries, including disabled ones, IDs and case-insensitive `owner/repo` pairs must be unique. Duplicate JSON keys are invalid. Start small: targets share 400 collection attempts and 180 seconds.
- **Every entry**, even a disabled or private one, needs a real `publishFrom` date (`YYYY-MM-DD`, UTC, inclusive). Enabling a target approves disclosure of its name and eligible traffic on or after that day when it is verified public. In the example, January 15 is eligible; January 14 is not. The dashboard covers at most 3,660 UTC days. Neither limit truncates encrypted history.

Check imported and backfilled dates. Public visibility today says nothing about a repository's past. If it becomes public later, previously private traffic within your approval window may qualify. Do not enable a target if that disclosure is unauthorized. Moving the cutoff earlier can expose more history. Disabling a target does not erase stored data or retract a published site.

Pause runs before changing approvals. Review the revised configuration and run a fresh authorized collection. A missing or inaccessible enabled target blocks successful publication; the previous site may remain online. See [recovery and rollback](INSTALLATION.md#recovery-and-rollback).

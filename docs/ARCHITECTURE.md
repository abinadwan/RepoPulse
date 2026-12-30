# Architecture

The [RepoPulse workflow](../.github/workflows/live-pages.yml) runs from `main` in the installation repository. `REPOPULSE_ENABLED=true` enables manual runs and the daily 02:23 UTC schedule. The workflow uses the `github-pages` concurrency group with `cancel-in-progress: false` to serialize collection through deployment.

```mermaid
flowchart LR
  T[GitHub metadata and traffic] -->|Read only| C[Verify public targets and filter dates]
  C --> M[Merge approved traffic]
  M <-->|Restore and save| H[(repopulse-state: history.json)]
  M --> P[Apply current Pages approvals]
  P --> A[Same-run feed artifact]
  A --> D[Recheck, build and deploy]
  D --> B[Dashboard and exports]
```

## Collection and storage

Manual `initialize` creates empty history once. Manual and scheduled `collect` require existing valid history, so a missing branch cannot silently start a replacement dataset. The `repopulse` environment holds [target approvals and a read-only PAT](CONFIGURATION.md). The job uses its native `GITHUB_TOKEN` with `contents: write` for installation storage, never to collect target traffic.

**The state write is publication.** The live path accepts only enabled targets verified public under their configured name and stable numeric ID. Only daily views, clones and their daily uniques on or after the target's inclusive `publishFrom` date are eligible for new records. The [public traffic schema](DATA_MODEL.md#public-traffic-history) also stores observation states and timestamps. Missing or failed observations do not erase better samples. Neither the full private source dataset nor raw API responses belong on the branch.

The [state store](../src/automation/state.mjs) checks the installation identity and reads a pinned commit from `repopulse-state`. Its tree contains only canonical `history.json` (48 MiB maximum). A changed snapshot advances the branch without a force update after revision and retention checks. A conflict requires a fresh restore, not an overwrite. Disabling a target or tightening a cutoff does not prune historical records. Inspect the saved revision even if later stages fail.

## Publication

Pages is a separate, narrower projection. It applies current approvals, identity, public visibility and the inclusive date cutoff again. The feed covers at most 3,660 UTC days ending on the update date and is limited to 16 MiB. The collection job transfers this feed within the same run. No dispatch or downstream workflow triggered by a Git push is needed.

The [live feed schema](../src/history/live-feed-schema.mjs) allows a feed timestamp, public repository labels, UTC dates, daily views and clones, corresponding daily unique counts and observation states. Partial and missing values are not zero. Both Pages builders emit exactly `index.html`, `feed.json`, `LICENSE` and `traffic-analytics.mjs`. Serve the relative `.mjs` asset with a JavaScript MIME type (the loopback preview serves `text/javascript`). The analytics module is static source from the candidate, not an input from the collection artifact; that artifact remains feed-only and subject to its existing integrity checks.

After any `github-pages` approval, deployment checks the exact feed digest, the installation's `main` and state SHAs, freshness and current public identities via authenticated GitHub metadata. It uses native `contents: read`, `pages: write` and `id-token: write` permissions without the target PAT or configuration. Failure can leave the last site online. Deployment approval cannot prevent or retract a state commit or feed artifact.

The [dashboard](../dashboard/index.html) fetches same-origin `./feed.json` without credentials and filters, compares and exports in the browser. The [local preview](../README.md#quick-start) and synthetic CI use a pinned fixture, not live secrets or state. CI does not deploy. See [analytics rules](ANALYTICS_RULES.md) and the [security model](SECURITY_MODEL.md).

## Workflow inventory

| Workflow | Responsibility |
| --- | --- |
| [live-pages.yml](../.github/workflows/live-pages.yml) | The current production Pages consumer on `main`; this unreleased candidate replaces its legacy dispatch contract with the opt-in **RepoPulse** collection and publication workflow. |
| [pages.yml](../.github/workflows/pages.yml) | Builds and validates synthetic Pages output; does not deploy. |
| [p05-ci.yml](../.github/workflows/p05-ci.yml) | Runs the Node.js verification matrix. |
| [p07-browser.yml](../.github/workflows/p07-browser.yml) | Runs synthetic Chromium, Firefox and WebKit smoke checks. |
| [security-audit.yml](../.github/workflows/security-audit.yml) | Runs repository security checks, separately from live collection. |

The P05 and P07 filenames retain existing workflow URLs and badge compatibility; descriptive display names identify their current purpose. Required job names are unchanged. See the [CI audit](audits/TEST_SUITE_CI_OPTIMIZATION.md).

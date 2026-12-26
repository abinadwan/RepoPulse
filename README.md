# ![RepoPulse — Your repositories. Your metrics. Your pulse.](docs/images/banner.png)

[![Latest Release](https://img.shields.io/github/v/release/abinadwan/RepoPulse?style=flat-square&label=Release&color=blue)](https://github.com/abinadwan/RepoPulse/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/abinadwan/RepoPulse/p05-ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/abinadwan/RepoPulse/actions/workflows/p05-ci.yml)
[![Security](https://img.shields.io/github/actions/workflow/status/abinadwan/RepoPulse/security-audit.yml?branch=main&style=flat-square&label=Security)](https://github.com/abinadwan/RepoPulse/actions/workflows/security-audit.yml)
[![MIT license](https://img.shields.io/badge/License-MIT-2EA44F?style=flat-square)](LICENSE)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Live-222222?style=flat-square&logo=github)](https://abinadwan.github.io/RepoPulse/)

[![Live Dashboard](https://img.shields.io/badge/Open-Live%20Dashboard-2EA44F?style=for-the-badge&logo=github)](https://abinadwan.github.io/RepoPulse/)

The live site runs the current v0.1.2 production deployment; the v0.1.3 health candidate is not yet integrated, operationally accepted or published.

**Keep a longer view of your GitHub traffic.** RepoPulse records daily views and clones before GitHub's rolling 14-day window moves on. Explore and compare that retained history in a bilingual dashboard, with per-metric coverage and CSV or JSON exports.

[Live Dashboard](https://abinadwan.github.io/RepoPulse/) · [Local Demo](#quick-start) · [Self-hosted Installation](docs/INSTALLATION.md) · [Configure targets](docs/CONFIGURATION.md) · [v0.1.3 candidate notes](docs/RELEASE-v0.1.3.md)

![JavaScript ESM](https://img.shields.io/badge/JavaScript-ESM-F7DF1E?logo=javascript&logoColor=black)
![Node.js 24 / 26 LTS](https://img.shields.io/badge/Node.js-24%20%7C%2026%20LTS-339933?logo=nodedotjs&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-dashboard-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS-styles-663399?logo=css&logoColor=white)
![GitHub REST API](https://img.shields.io/badge/GitHub-REST%20API-181717?logo=github&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-CI-2088FF?logo=githubactions&logoColor=white)
![Playwright 1.66.0 (CI only)](https://img.shields.io/badge/Playwright-1.66.0%20%28CI%20only%29-2E8555)

## Dashboard

Open the [Live Dashboard](https://abinadwan.github.io/RepoPulse/) to see the current production site, or use the [Local Demo](#quick-start) for a credential-free synthetic preview. The published v0.1.2 source retains one repository for collection, approved JSON history and Pages, with separately gated self-monitoring; the target collector never writes to monitored repositories. The v0.1.3 candidate adds bounded operational health and corrected coverage, but the production site is not evidence of those candidate features until separately accepted.

- **Inspect daily traffic.** See views, clones and daily unique counts where available. Gaps distinguish missing observations from zeroes.
- **Compare repositories.** Apply one date range and check how many days each metric covers before comparing totals.
- **Explore in English or Arabic.** Switch between left-to-right and right-to-left layouts, choose a light or dark theme, and download filtered data as CSV or JSON.

### Dashboard previews

[![RepoPulse in English with daily views, clones, and observed-day coverage](docs/images/dashboard-en-light.png)](docs/images/dashboard-en-light.png)

| Other views | Preview |
| --- | --- |
| English · dark | [Dashboard](docs/images/dashboard-en-dark.png) |
| العربية · light | [Dashboard](docs/images/dashboard-ar-light.png) |
| العربية · dark | [Dashboard](docs/images/dashboard-ar-dark.png) |
| العربية · mobile | [Dashboard](docs/images/dashboard-ar-mobile.png) |

These captures use the built-in synthetic data. The [local demo](#quick-start) runs without credentials or external assets.

## Traffic examples

These synthetic examples compare traffic across shared days and show how missing observations appear in the history.

![Repository Views — daily counts for Example project, with no observation on January 4.](docs/images/views.svg)
![Repository Clones — daily counts for Example project, with no observations on January 4 and 5.](docs/images/clones.svg)

![Repository Comparison — totals for Example project and Example library across two shared UTC days.](docs/images/comparison.svg)
![Historical Trends — weekly views and clones observations, with a gap on January 26.](docs/images/trends.svg)

## Quick start

Use Node.js **24.21.0** or **26.14.0** LTS from the root of the source checkout or an extracted source archive. No package installation is required.

```sh
node dashboard/preview.mjs
```

Open <http://127.0.0.1:4173/>. If the port is busy, pass another port as the first argument. Stop the server with Ctrl+C.

1. Select **Example project**. The solid green series shows views. The dashed copper series shows clones. Hover or tap a date, or Tab to the chart and use the arrow keys. The data table lists the dated observations.
2. Set the interval to **January 3–5, 2026**. Both endpoints are included. The demo shows **119 views across two days** and **12 clones on one day**. January 4 has no observation. The dash on January 5 means the clone count is unknown. A recorded zero is displayed as zero.
3. Under **Compare with**, choose **Example library**. Both repositories use the same date filter. Check observed days for each metric before interpreting totals. The chart and downloads cover the primary repository and selected dates.
4. Choose **CSV** or **JSON** to download the filtered observations. Switch **Language** for the Arabic right-to-left interface and use **Appearance** to choose the system setting, light, or dark.

The preview and synthetic CI use a pinned fixture. Neither collects metrics nor deploys to Pages.

## Collect your own metrics

**Enable a target only if you approve permanent public disclosure.** Traffic for a public repository is not automatically public. RepoPulse commits readable `history.json` to `repopulse-state` before deploying Pages. The Git record includes repository IDs and labels, daily views, clones, daily unique counts, observation states and timestamps from the inclusive `publishFrom` date. Check backfilled and imported dates too. Git revisions and copies can survive a later visibility change, disabling a target or taking the site offline.

Follow the [installation guide](docs/INSTALLATION.md) for the full setup and the [configuration reference](docs/CONFIGURATION.md) for permissions, target examples and publication dates.

1. Put reviewed source on `main`. Restrict the `repopulse` and `github-pages` environments to `main`. Protect the state branch against deletion and force pushes. Choose **GitHub Actions** as the Pages source.
2. Set two secrets in `repopulse`: `REPOPULSE_GITHUB_TOKEN` (a fine-grained PAT with read-only Metadata and Administration on selected targets) and `REPOPULSE_TARGETS_JSON` (pin each public repository with `expectedId` and approve its `publishFrom` date).
3. **Already collecting?** Keep the workflow disabled and follow the [migration instructions](docs/INSTALLATION.md#offline-migration) instead. For a new installation, set the repository variable `REPOPULSE_ENABLED=true` when ready. Run **Actions → RepoPulse → Run workflow** on `main` with mode `initialize` once.
4. After `initialize` creates empty `history.json`, run `collect` manually and verify the saved revision and Pages output. This is a live run, not a preview. The daily 02:23 UTC schedule can start late and never initializes history. The installation does not monitor itself by default; the candidate's explicit `selfMonitoring` opt-in requires separate identity, permission, disclosure and production activation approval. Do not infer activation from publishing source.

### Live data pipeline

The [RepoPulse workflow](.github/workflows/live-pages.yml) uses native GitHub Actions job permissions for state writes and Pages deployment. The target PAT is for reading GitHub data only.

```mermaid
flowchart LR
    Targets[GitHub REST API] -->|Read only| Job[Collect on main]
    Job --> Filter[Verify public identity and approved dates]
    Filter <-->|Restore and save| State[(Public traffic history)]
    Filter --> Check[Recheck identity and public visibility]
    Check --> Pages[GitHub Pages]
    Pages --> Browser[Dashboard and exports]
```

Treat both the state branch and Pages as public. Dashboard filters do not restrict access to either dataset. Never commit private history, credentials or configuration. If a site exposes unintended data, stop publication, take the site offline and review the Git history and artifacts separately.

**Never clear or reinitialize history after a failure.** Pause runs, preserve `repopulse-state` and use the [recovery instructions](docs/INSTALLATION.md#recovery-and-rollback). Synthetic CI does not verify production token grants, deployment or scheduling; confirm the first unattended run after any separately authorized cutover.

## Data and limits

| Source | Interpretation |
| --- | --- |
| GitHub traffic | GitHub exposes a rolling 14-day window. Views and clones count events. Coverage is the number of UTC days with an observation for that metric. |
| Git history | Up to 48 MiB of public traffic JSON per snapshot. Back up the state branch and monitor its growth. |
| Pages feed | Up to 16 MiB of dashboard data. A failed deployment does not undo a history commit. |

The dashboard displays daily views and clones, including daily unique counts where available.

Missing observations are not treated as zero. Daily unique counts should not be interpreted as deduplicated unique visitors across multiple days.

Read the [analytics rules](docs/ANALYTICS_RULES.md) and [API contracts](docs/API_CONTRACTS.md) for semantics, permissions, and limits.

## Project resources

- [Installation guide](docs/INSTALLATION.md) · [Configuration reference](docs/CONFIGURATION.md)
- [Architecture](docs/ARCHITECTURE.md) · [Design and brand assets](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)
- [Security model](docs/SECURITY_MODEL.md) · [Report a vulnerability privately](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [MIT license](LICENSE)
- [v0.1.3 candidate notes](docs/RELEASE-v0.1.3.md) · [v0.1.2 release notes](docs/RELEASE-v0.1.2.md) · [Release process](docs/RELEASE_PROCESS.md) · [CI optimization audit](docs/audits/TEST_SUITE_CI_OPTIMIZATION.md) · [Test inventory](docs/audits/TEST_INVENTORY.md)
- [Historical migration](docs/INSTALLATION.md#offline-migration) · [Recovery and rollback](docs/INSTALLATION.md#recovery-and-rollback)

---

<p align="center">
  <strong>RepoPulse — Your repositories. Your metrics. Your pulse.</strong>
  <br><br>
  <a href="https://abinadwan.github.io/RepoPulse/">
    <img src="https://img.shields.io/badge/Open-Live%20Dashboard-2EA44F?style=for-the-badge&amp;logo=github" alt="Live Dashboard">
  </a>
  <a href="#quick-start">
    <img src="https://img.shields.io/badge/Explore%20the%20Demo-2EA44F?style=for-the-badge&logo=github&logoColor=white" alt="Explore the demo">
  </a>
</p>

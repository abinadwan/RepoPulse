# ![RepoPulse — Your repositories. Your metrics. Your pulse.](docs/images/banner.png)

**Keep a longer view of your GitHub traffic.** RepoPulse records daily views and clones before GitHub's rolling 14-day window moves on. Explore and compare that retained history in a bilingual dashboard, with per-metric coverage and CSV or JSON exports.

[![Latest stable GitHub Release](https://img.shields.io/github/v/release/abinadwan/RepoPulse?style=for-the-badge&logo=github&logoColor=white&color=2EA44F)](https://github.com/abinadwan/RepoPulse/releases/latest)

[Run the demo](#quick-start) · [Install RepoPulse](docs/INSTALLATION.md) · [Configure targets](docs/CONFIGURATION.md) · [Understand the data](#data-and-limits) · [MIT license](LICENSE)

![JavaScript ESM](https://img.shields.io/badge/JavaScript-ESM-F7DF1E?logo=javascript&logoColor=black)
![Node.js 24 / 26 LTS](https://img.shields.io/badge/Node.js-24%20%7C%2026%20LTS-339933?logo=nodedotjs&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-dashboard-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS-styles-663399?logo=css&logoColor=white)
![GitHub REST API](https://img.shields.io/badge/GitHub-REST%20API-181717?logo=github&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-CI-2088FF?logo=githubactions&logoColor=white)
![Playwright 1.66.0 (CI only)](https://img.shields.io/badge/Playwright-1.66.0%20%28CI%20only%29-2E8555)
![MIT license](https://img.shields.io/badge/License-MIT-2EA44F)

## Dashboard

Run RepoPulse in **one GitHub repository**. A single GitHub Actions workflow collects traffic for your selected repositories, saves encrypted history on a dedicated branch and deploys a static dashboard to GitHub Pages. The collector never writes to the repositories it monitors.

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

**Treat Pages as public, even if your installation repository is private.** Anyone with access to the site can read its entire feed, regardless of dashboard filters. Publish only repository names and traffic you have permission to share.

Follow the [installation guide](docs/INSTALLATION.md) for the full setup and the [configuration reference](docs/CONFIGURATION.md) for permissions, target examples and publication dates.

1. Put the reviewed source on `main` in your installation repository. Protect workflow changes and the `repopulse` environment. Choose **GitHub Actions** as the Pages source.
2. Set three secrets in `repopulse`: `REPOPULSE_GITHUB_TOKEN` (one fine-grained, read-only PAT for the targets), `REPOPULSE_HISTORY_KEY` (32 random bytes encoded as Base64) and `REPOPULSE_TARGETS_JSON` (pin each repository with `expectedId` and review `publishFrom` before publication). Back up the key securely, separate from the history.
3. **Already collecting?** Keep the workflow disabled and follow the [migration and rollback notes](docs/RELEASE-v0.1.1.md#migration-and-rollback) instead. For a new installation, set the repository variable `REPOPULSE_ENABLED=true` when ready. Run **Actions → RepoPulse → Run workflow** on `main` with mode `initialize` once.
4. Run `collect` manually and verify the encrypted revision and Pages output. This is a live run, not a preview. The same workflow schedules daily collection at 02:23 UTC. Scheduled runs can start late and never initialize history. The installation must not monitor itself.

### Live data pipeline

The [RepoPulse workflow](.github/workflows/live-pages.yml) uses native GitHub Actions job permissions for state writes and Pages deployment. The target PAT is for reading GitHub data only.

```mermaid
flowchart LR
    Targets[GitHub REST API] -->|Read only| Job[Collect on main]
    Job <-->|Restore and save| State[(Encrypted repopulse-state branch)]
    Job --> Filter[Select approved public traffic]
    Filter --> Check[Recheck identity and public visibility]
    Check --> Pages[GitHub Pages]
    Pages --> Browser[Dashboard and exports]
```

Only approved dates for verified public repositories belong in the live feed. Private and internal repositories, raw history, credentials and configuration stay out of Pages. Visibility checks cannot retract earlier downloads. If a site exposes data you no longer want to share, stop publication and take the site offline; disabling a schedule alone does not remove a deployment.

**Never clear or reinitialize history after a failure.** Pause runs, preserve `repopulse-state` and the matching key, and use the [recovery instructions](docs/INSTALLATION.md).

## Data and limits

| Source | Interpretation |
| --- | --- |
| GitHub traffic | GitHub exposes a rolling 14-day window. Views and clones count events. Coverage is the number of UTC days with an observation for that metric. |
| Referrers and popular paths | Ranked snapshots can overlap. Keep them in private history and interpret each snapshot individually. |
| Repository and release metadata | Stars, forks, subscribers, and uploaded release asset downloads can be recorded privately. Download counts are cumulative observations. |

The dashboard displays daily views and clones, including daily unique counts where available.

Missing observations are not treated as zero. Daily unique counts should not be interpreted as deduplicated unique visitors across multiple days.

Read the [analytics rules](docs/ANALYTICS_RULES.md) and [API contracts](docs/API_CONTRACTS.md) for semantics, permissions, and limits.

## Project resources

- [Installation guide](docs/INSTALLATION.md) · [Configuration reference](docs/CONFIGURATION.md)
- [Architecture](docs/ARCHITECTURE.md) · [Design and brand assets](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)
- [Security model](docs/SECURITY_MODEL.md) · [Report a vulnerability privately](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [MIT license](LICENSE)

---

<p align="center">
  <strong>RepoPulse — Your repositories. Your metrics. Your pulse.</strong>
  <br><br>
  <a href="#quick-start">
    <img src="https://img.shields.io/badge/Explore%20the%20Demo-2EA44F?style=for-the-badge&logo=github&logoColor=white" alt="Explore the demo">
  </a>
</p>

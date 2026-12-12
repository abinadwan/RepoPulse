# ![RepoPulse — Your repositories. Your metrics. Your pulse.](docs/images/banner.png)

**Keep a longer view of your GitHub traffic.** RepoPulse records daily views and clones before GitHub's rolling 14-day window moves on. Explore and compare that retained history in a bilingual dashboard, with per-metric coverage and CSV or JSON exports.

[Run the demo](#quick-start) · [Set up private collection](docs/INSTALLATION.md) · [Understand the data](#data-and-limits) · [MIT license](LICENSE)

![JavaScript ESM](https://img.shields.io/badge/JavaScript-ESM-F7DF1E?logo=javascript&logoColor=black)
![Node.js 24 / 26 LTS](https://img.shields.io/badge/Node.js-24%20%7C%2026%20LTS-339933?logo=nodedotjs&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-dashboard-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS-styles-663399?logo=css&logoColor=white)
![GitHub REST API](https://img.shields.io/badge/GitHub-REST%20API-181717?logo=github&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-CI-2088FF?logo=githubactions&logoColor=white)
![Playwright 1.66.0 (CI only)](https://img.shields.io/badge/Playwright-1.66.0%20%28CI%20only%29-2E8555)
![MIT license](https://img.shields.io/badge/License-MIT-2EA44F)

## Dashboard

[![RepoPulse in English with daily views, clones, and observed-day coverage](docs/images/dashboard-en-light.png)](docs/images/dashboard-en-light.png)

| Other views | Preview |
| --- | --- |
| English · dark | [Dashboard](docs/images/dashboard-en-dark.png) |
| العربية · light | [Dashboard](docs/images/dashboard-ar-light.png) |
| العربية · dark | [Dashboard](docs/images/dashboard-ar-dark.png) |
| العربية · mobile | [Dashboard](docs/images/dashboard-ar-mobile.png) |

These captures use the built-in synthetic data. The local demo runs without credentials or external assets.

## Traffic examples

Explore synthetic daily observations, shared-day comparisons, and retained history. Gaps mark dates without an observation.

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

## Collect your own metrics

Use a private source repository for the opt-in GitHub Actions workflow and a separate private storage repository for history. The collector reads the tracked repositories through the GitHub REST API. It uses a separate, storage-scoped token for revision-checked writes to history. The private installation runs manually.

```mermaid
flowchart TD
    A[Prepare private source and storage] --> B{History exists?}
    B -->|Yes| C[Keep and verify history]
    B -->|No| D[Initialize empty history once]
    C --> E[Set targets and storage identity]
    D --> E
    E --> F[Configure separate scoped tokens]
    F --> G[Confirm manual workflow run]
    G --> H[Verify result and stored revision]
```

Follow the [installation guide](docs/INSTALLATION.md) for permissions, upgrades, and recovery.

### Data boundaries

```mermaid
flowchart LR
    subgraph Private["Private collection"]
        API[GitHub REST API] -->|Read-only metrics| Job[GitHub Actions]
        Store[(Private history repository)] <-->|Restore and revision-checked save| Job
    end
    subgraph Demo["Synthetic demo"]
        Sample[Pinned synthetic feed] --> Build[Static Pages package]
        UI[Standalone dashboard] --> Build
        Build -->|Local verification| Browser[Browser]
        Build -.->|Separate deployment approval| Pages[GitHub Pages]
        Browser --> Export[CSV or JSON]
    end
```

The dashboard reads a limited same-origin feed. The synthetic demo and CI use a pinned fixture. The opt-in [live workflow](docs/INSTALLATION.md#operate-opt-in-live-pages) publishes allowlisted daily totals and daily uniques for identity-verified public repositories after a successful private collection. Configuration and production authorization are required.

## Data and limits

| Source | Interpretation |
| --- | --- |
| GitHub traffic | GitHub exposes a rolling 14-day window. Views and clones count events. Coverage is the number of UTC days with an observation for that metric. |
| Referrers and popular paths | Ranked snapshots can overlap. Keep them in private history and interpret each snapshot individually. |
| Repository and release metadata | Stars, forks, subscribers, and uploaded release asset downloads can be recorded privately. Download counts are cumulative observations. |

The dashboard displays daily views and clones. Read the [analytics rules](docs/ANALYTICS_RULES.md) and [API contracts](docs/API_CONTRACTS.md) for semantics, permissions, and limits.

## Project resources

- [Architecture](docs/ARCHITECTURE.md) · [Design and brand assets](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)
- [Security model](docs/SECURITY_MODEL.md) · [Report a vulnerability privately](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [MIT license](LICENSE)

# ![RepoPulse — Your repositories. Your metrics. Your pulse.](docs/images/banner.svg)

Track GitHub traffic beyond the 14-day window. RepoPulse collects metrics from repositories you manage and keeps successive observations in a separate private GitHub repository. The bilingual dashboard lets you explore daily views and clones without giving your browser a GitHub token.

**Start with the [demo](#quick-start)** to explore sample data, or **[set up private collection](docs/INSTALLATION.md)** to preserve your own history. The demo does not connect to your private store.

| English · Light | Arabic · Dark |
| :---: | :---: |
| [![English dashboard with daily views and clones, a gap on January 4, and a table of UTC totals](docs/images/dashboard-en-light.png)](docs/images/dashboard-en-light.png) | [![Right-to-left Arabic dashboard showing the same traffic chart and missing clone count in dark mode](docs/images/dashboard-ar-dark.png)](docs/images/dashboard-ar-dark.png) |

Both screenshots show the bundled synthetic data. Select an image for the full-size view.

## Quick start

From the root of a source checkout or extracted source archive, use Node.js **24.21.0** or **26.14.0** LTS. No package installation, credentials or GitHub API access are needed for the demo.

```sh
node dashboard/preview.mjs
```

Open <http://127.0.0.1:4173/>. If the port is busy, run `node dashboard/preview.mjs 4174` and use port `4174`. Stop the preview with Ctrl+C.

### Read the chart

1. Select **Example project**. The purple line shows views and the green line shows clones. Hover over a point or use Tab and the arrow keys to inspect the daily values. The table gives the same numbers in UTC.
2. Set the date range to **January 3–5, 2026**. Both endpoints are included. You should see **119 views across two days** and **12 clones on one day**. January 4 has no row, and the dash on January 5 means the clone count is unknown, not zero.
3. Choose **Example library** under **Compare with**. Compare totals **and days with data** in the summary below the table. The chart and CSV/JSON exports still cover only the primary repository and selected dates.
4. Switch **Language** to Arabic for a right-to-left layout. **Appearance** follows your system or uses a light or dark theme.

## Traffic examples

These standalone illustrations use synthetic data. They explain how to read the numbers, not additional dashboard controls. Select any chart to enlarge it.

[![Repository views by UTC day, with no sample on January 4](docs/images/views.svg)](docs/images/views.svg)

[![Daily clones, with missing observations on January 4 and 5](docs/images/clones.svg)](docs/images/clones.svg)

[![Repository comparison using only January 1 and 2, the two dates both projects share](docs/images/comparison.svg)](docs/images/comparison.svg)

[![Historical traffic trends illustrated with synthetic observations](docs/images/trends.svg)](docs/images/trends.svg)

## Collect your own metrics

The collector uses GitHub Actions. You need access to the repositories you monitor and two private repositories of your own.

1. Put the reusable source in a **private source repository**. Initialize history once in a **separate private storage repository**. Never put private history in the dashboard directory.
2. Configure the storage identity and target list. Use a read-only collection token and a different token that can write only to storage.
3. Follow the [installation and configuration guide](docs/INSTALLATION.md) to enable and run **Private instance collection** manually. Verify the result in private storage before relying on it. The reusable workflow does not schedule runs or deploy a site.

### Installation at a glance

```mermaid
flowchart TD
    A[Create private source and storage] --> B{Existing history?}
    B -->|Yes| C[Keep history and verify backup]
    B -->|No| D[Initialize empty history once]
    C --> E[Set storage identity and targets]
    D --> E
    E --> F[Configure two scoped tokens]
    F --> G[Enable and confirm manual run]
    G --> H[Check result and storage revision]
```

### Where the data goes

```mermaid
flowchart TD
    subgraph Private[Private collection]
        API[GitHub REST API] -->|Read only| Job[GitHub Actions]
        Store[(Private history)] -->|Restore| Job
        Job -->|Revision-checked save| Store
    end
    subgraph Demo[Public-safe demo]
        Sample[Synthetic feed and dashboard] --> Build[Static build]
        Build -.->|Optional deployment| Pages[GitHub Pages]
        Pages --> UI[Browser dashboard]
        UI --> Export[CSV or JSON]
    end
```

**Why two paths?** The browser reads a limited daily traffic feed, not the private history format. Running the collector does not update the demo. The Pages build accepts only the pinned synthetic sample.

## Data and limits

| Source | What to expect |
| --- | --- |
| GitHub traffic | GitHub exposes a rolling 14-day window. Collect regularly to retain earlier days. Missed days outside the window cannot be reconstructed. Views and clones count events, not distinct people. |
| Referrers and popular paths | Ranked snapshots cover overlapping windows. Adding them together would double-count activity. These lists stay out of the dashboard feed. |
| Repository and release metadata | The collector can record stars, forks, subscribers and uploaded release asset download counts. Downloads are cumulative observations, not installations. These metrics are not plotted on the traffic chart. |

For endpoint permissions and collection limits, see the [API contracts](docs/API_CONTRACTS.md). For upgrades, recovery precautions and failed runs, see the [installation guide](docs/INSTALLATION.md).

## Project resources

- [Architecture](docs/ARCHITECTURE.md) · [Analytics and exports](docs/ANALYTICS_RULES.md)
- [Security model](docs/SECURITY_MODEL.md) · [Report a vulnerability privately](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [MIT license](LICENSE)

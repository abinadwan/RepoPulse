# RepoPulse design and assets

The mark joins two repository nodes with a stepped activity trace. It uses evergreen and mint for the brand. Charts pair solid green circles for views with dashed copper squares for clones, so series remain distinct by shape and line style.

| Asset | Where to use it |
| --- | --- |
| [Primary logo](images/logo.svg) | Default lockup on a neutral light surface |
| [Dark-background logo](images/logo-dark.svg) | Lockup on a dark surface |
| [Monochrome logo](images/logo-mono.svg) | Single-ink applications on a light surface |
| [Mark](images/logo-mark.svg) · [Wordmark](images/wordmark.svg) | Compact identification and text-only lockup |
| [Favicon](images/favicon.svg) | Reference SVG for the embedded dashboard icon |
| [README banner](images/banner.png) | Approved artwork for the repository landing page |
| [Original SVG banner](images/banner.svg) | Retained vector artwork from the brand kit |
| [Social preview PNG](images/social-preview.png) · [SVG source](images/social-preview.svg) | 1280 × 640 repository preview |
| [Views](images/views.svg) · [Clones](images/clones.svg) · [Comparison](images/comparison.svg) · [History](images/trends.svg) | Self-contained synthetic examples |

## Dashboard

The live dashboard reads the approved traffic feed only: daily views, clones and their daily uniques. It does not display or export the metrics retained in offline legacy history.

The standalone HTML owns the visual tokens. Color roles separate app background, surfaces, controls, chart grids, focus, and error feedback. Theme variables cover light and dark palettes. System appearance tracks the browser preference. The type scale uses Segoe UI and system fallbacks for English and Tahoma and system fallbacks for Arabic. No font or asset requests go to a third party.

Controls have a 44 px minimum height. Field labels remain visible at narrow widths. A skip link moves focus to the dashboard. The chart uses one tab stop with Left and Right to move chronologically, Home and End to jump, and Escape to clear the active reading. An HTML table gives the dated values independently of the visualization. The chart remains chronological left to right in both languages. The application layout follows the document direction, while native date controls follow the browser's date-entry conventions.

Views and clones use a common count scale. Line segments join consecutive observed days only. A zero appears on the baseline. Short chart windows let the user inspect unobserved days explicitly, and longer windows keep keyboard navigation on observed dates. Comparison bars show raw totals only when both repositories have complete coverage of the same selected UTC window for that metric. Otherwise the observations and coverage are shown without relative bars. Exports use the primary repository's filtered feed rows, not the complete state branch or its numeric repository IDs.

Motion is limited to a short control background transition when reduced motion is disabled. Use synthetic data for documentation and screenshot updates. Capture at 1440 px wide for desktop and around 390 px for mobile, using the actual built dashboard in both locales and themes.

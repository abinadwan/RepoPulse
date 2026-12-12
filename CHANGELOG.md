# Changelog

## Unreleased — v0.1.0 release candidate

- Add an opt-in public-only traffic projection and authenticated artifact delivery to Pages. Display daily unique traffic, freshness and observation coverage. Synthetic CI validates without deploying.

- Refresh the dashboard and add localized traffic inspection, per-repository comparison bars with coverage, date reset, and feed retry.
- Add the RepoPulse brand kit, GitHub social preview, and synthetic documentation charts and dashboard captures.

- Align synthetic CI with main-based GitHub Flow and require private repository visibility for scheduled operational collection.
- Add technology stack badges to the README.
- Establish project requirements, governance, and release gates. No product release yet.
- Add a read-only GitHub collector and validated, revision-checked private history storage. Verify Release Assets against an isolated private test fixture.
- Add a credential-free synthetic dashboard for daily views and clones with English and Arabic, responsive charts, and CSV/JSON exports. The Pages build packages only the synthetic site and license; it does not deploy.
- Support opt-in manual private installation runs with separate collection and storage credentials. The scheduled P05 verification job uses an earlier revision. Rehearse an in-place upgrade without reinitializing history.
- Verify Windows and Linux on Node.js 24.21.0 and 26.14.0 LTS, and test the synthetic dashboard in Chromium, Firefox and WebKit.
- Release limitations: live asset evidence covers an isolated fixture, not all tracked repositories. Public deployment and distribution require separate approval and verified branch protection.
- Reject unsupported collector configuration fields, harden throttling and interrupted-response handling, and withhold ambiguous release asset attribution.

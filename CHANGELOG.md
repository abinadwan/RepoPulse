# Changelog

## v0.1.3 — approved for publication 2026-12-27

- Add owner-approved, narrowly projected collection/deployment/pipeline health to the v2 feed and bilingual dashboard, retaining `unknown` where authenticated evidence is unavailable. Freshness is based on a verified collection timestamp, not the feed update clock. Time-qualified historical rates retain their original inventory-cutoff window and calculation time; a later publication cannot rebase them.
- Link retained post-deployment health to a subsequent publication through authenticated Actions repository, workflow, run, attempt and HEAD metadata, artifact digest and bounded evidence validation. No new PAT, repository or infrastructure is needed.
- Correct selected-date coverage for independent views/clones observations, partial/missing states and genuine zeros using the approved eligible UTC-day denominator. Preserve legacy v2 unknown-coverage handling and existing state history.
- Close P03-02 after production run `52144334083` attempt 1 on `be46d5f198f82885b2531c5b77f58f6cb4553bbe`: collection of all eight approved repositories, history preservation, dependent deployment, independently verified served bytes, historical attempt attribution and the English/Arabic public presentation passed. Current statuses remain Unknown because the producing feed precedes its own completion; a separately authenticated completed predecessor appears as `lastVerified`. Numeric 30-day rates remain unavailable when older manual-run eligibility and stage proofs are insufficient, rather than asserting a false denominator.

See the [v0.1.3 release notes](docs/RELEASE-v0.1.3.md). This source checkpoint records owner-approved publication; the GitHub Release and exact tag remain the authoritative publication record.

## v0.1.2 — published 2026-12-19

- Add an explicit, default-off `selfMonitoring` opt-in for the installation repository, with numeric identity, public visibility, approved disclosure cutoff and separate read-only collector credential checks; retain rejection of implicit own-target collection.
- Make partial target failures non-destructive; handle UTC observation boundaries and idempotent replay without dropping earlier approved observations.
- Expand synthetic regressions for outbound state validity/size, concurrent writers, interrupted commits/lost responses, stale backup refusal, retained history and recovery; existing public schema v1 and state writer remain unchanged.
- Document controlled recovery with paused writers, verified current revision and ancestry, reconciliation of newer observations and no force-push, reset or automatic reinitialization. Broaden synthetic CI pull-request triggers to the development branch; the live collection workflow remains unchanged.

See the [v0.1.2 release notes](docs/RELEASE-v0.1.2.md) and [published release](https://github.com/abinadwan/RepoPulse/releases/tag/v0.1.2), tagged at `100baa774362d7a40632c2100ad72080b3243616`. Publication alone did not authorize self-monitoring activation.

## v0.1.1 — published 2026-12-18

- Run public traffic collection, JSON history storage and GitHub Pages deployment in one installation repository. One opt-in workflow on `main` handles manual initialization, manual collection and daily runs.
- Save only approved traffic in readable `history.json` on `repopulse-state`. Approving a target authorizes permanent disclosure of its eligible traffic in Git. Migration excludes private data and unrelated analytics; keep the original backup separate.
- Use two environment secrets: a read-only personal access token (PAT) for target repositories and the target approvals. Native job permissions handle state writes and deployment.
- Pin repository identity with `expectedId`, set the first eligible date with the inclusive `publishFrom` cutoff, and recheck public visibility before deployment. Keep the credential-free demo and synthetic CI separate from live publication.
- Link the first README badge to the latest stable GitHub Release. It tracks published releases, not this draft.

See the [v0.1.1 release notes and migration guidance](docs/RELEASE-v0.1.1.md). The historical draft status in those source notes is preserved; the authoritative [published release](https://github.com/abinadwan/RepoPulse/releases/tag/v0.1.1) is tagged at `f55f9d71cedff8ae2030ae20ed3c25f27ac385a8`.

## v0.1.0 development history

- Refresh the dashboard and add localized traffic inspection, per-repository comparison bars with coverage, date reset, and feed retry.
- Add the RepoPulse brand kit, GitHub social preview, and synthetic documentation charts and dashboard captures.

- Align synthetic CI with main-based GitHub Flow.
- Add technology stack badges to the README.
- Establish project requirements, governance, and release gates.
- Add a read-only GitHub collector and validated, revision-checked private history storage. Verify Release Assets against an isolated private test fixture.
- Add a credential-free synthetic dashboard for daily views and clones with English and Arabic, responsive charts, and CSV/JSON exports. The Pages build packages only the synthetic site and license; it does not deploy.
- Rehearse an in-place upgrade without reinitializing history.
- Verify Windows and Linux on Node.js 24.21.0 and 26.14.0 LTS, and test the synthetic dashboard in Chromium, Firefox and WebKit.
- Release limitations: live asset evidence covers an isolated fixture, not all tracked repositories. Public deployment and distribution require separate approval and verified branch protection.
- Reject unsupported collector configuration fields, harden throttling and interrupted-response handling, and withhold ambiguous release asset attribution.
- Add an opt-in public traffic feed for Pages with daily unique counts, freshness and observation coverage.

# Security policy

## Supported versions

RepoPulse has no supported published versions yet.

## Reporting a vulnerability

Do not open a public issue or pull request for a suspected vulnerability or data exposure. If GitHub private vulnerability reporting is enabled, use the private reporting option in the repository's Security tab. Otherwise, contact the repository owner through an existing private channel. If you don't have one, ask how to report privately without sharing details. Before release, the owner must enable and verify a private reporting channel.

Include the affected version or revision, the potential impact and, if possible, a minimal example using synthetic data. Omit credentials, private configuration, real metrics, logs and private imports, even in a private report.

If a credential may have been exposed, revoke or rotate it promptly. Keep credentials out of Git and the browser. Limit the target token to the selected repositories, with read-only access to Metadata and Administration.

Treat the state branch, artifacts and Pages as public. Writing `history.json` publishes approved repository IDs, labels, dates, traffic counts, daily uniques and states, even if deployment fails. Keep private legacy snapshots and configuration out of Git. If unapproved information may have been published, pause collection and deployments, restrict access where possible and follow the [recovery guidance](docs/INSTALLATION.md). Stopping collection does not unpublish Pages. Removing a file or disabling a target cannot recall Git history, caches or downloads.

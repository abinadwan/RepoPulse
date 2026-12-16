# Security policy

## Supported versions

RepoPulse has no supported published versions yet.

## Reporting a vulnerability

Do not open a public issue or pull request for a suspected vulnerability or data exposure. If GitHub private vulnerability reporting is enabled, use the repository Security tab and its private reporting option. Otherwise, contact the repository owner through an existing private channel. If you have no such channel, ask for a private way to report without disclosing any details. Before release, the owner must enable and verify a private vulnerability reporting channel.

Include the affected version or revision, the potential impact and, if possible, a minimal example using synthetic data. Omit credentials, private configuration, real metrics, logs and private imports, even in a private report.

If a credential may have been exposed, revoke or rotate it promptly. Keep credentials out of Git and the browser. Use only the documented read permissions for tracked repositories. Treat Pages as public. If the history key is exposed, assume anyone with access to encrypted revisions and that key can read them. Pause runs, preserve state and follow the [recovery guidance](docs/INSTALLATION.md). Disabling collection does not take Pages offline.

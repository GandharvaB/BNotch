# Security Policy

BNotch (**Developed by "BELLI"**) security reporting and defensive guarantees.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |

## Reporting a Vulnerability

Please **do not open public GitHub issues** for security vulnerabilities.

Instead, report potential vulnerabilities privately through:
- **GitHub Private Vulnerability Reporting:** https://github.com/GandharvaB/BNotch/security/advisories/new

Include:
1. Affected platform and BNotch version (`About -> Copy Diagnostics` works locally if helpful — remember to strip anything you do not want to share).
2. Clear reproduction steps or proof-of-concept.
3. Expected impact (e.g., IPC input validation, Files Tray or Pipeline path traversal, ICS feed parsing/SSRF, capability escape).

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

## Security Model Summary

BNotch runs locally as a desktop shell using Tauri v2 with:
- Least-privilege per-window capabilities (`island`, `multi-display`, and `settings` capability splits)
- A strict WebView Content Security Policy (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`)
- Absolute path and script-target denylist checks in Files Tray & Pipeline commands (pipelines execute only typed Rust file actions and never invoke shell commands)
- Scheme, length (`<= 2048`), private/loopback/link-local IP blocking, and `2 MB` body limits on `.ics` calendar URLs
- Signed `tauri-plugin-updater` release manifests verified with the embedded Ed25519/minisign public key

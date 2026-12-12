# Security Policy

## Scope and Design Controls

- PROJECT H-12 runs entirely client-side with local IndexedDB persistence and zero required user accounts or backend telemetry by default.
- Imported save JSON files are strictly schema-validated with Zod before deserialization and never executed as code.
- External links open safely without exposing privileged internals; production builds disable developer debug panels unless explicitly toggled by the local player.
- Geographic datasets are filtered offline to exclude private residential interiors, restricted zones, security checkpoints, and surveillance infrastructure.
- Content Security Policy headers and dependency audits (`pnpm audit`) are maintained as part of release verification.

## Reporting a Vulnerability

If you discover a security or privacy issue in PROJECT H-12, please open a private security advisory on GitHub at `https://github.com/AlleyNawaz/project-h12/security/advisories/new` or contact the repository maintainer before public disclosure.

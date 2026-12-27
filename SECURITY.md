# Security Policy

[English](SECURITY.md) · [简体中文](SECURITY.zh-CN.md)

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |
| Older or unreleased builds | No |

## Reporting a vulnerability

Please report security issues **privately** through GitHub:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (GitHub Security Advisories).
3. Include a description, reproduction steps, affected version, and impact.

Do not open a public issue, discussion, or pull request for an unfixed vulnerability. Do not include real access tokens, credentials, personal file paths, or private user data in the report; use redacted examples.

If private vulnerability reporting is unavailable, open a minimal public issue asking the maintainers for a private contact channel without disclosing technical details.

## Scope

Reports are especially welcome for:

- MCP authentication bypass, token disclosure, or unauthorized local access;
- bypassing the loopback-only HTTP listener or `Host`/`Origin` checks;
- reading command text or sensitive environment values through APIs that should not expose them;
- deleting, moving, or overwriting files outside the workbench data directory;
- path traversal or unsafe cleanup in `icons/`, `temp-run/`, or backup handling;
- corrupting or overwriting client configuration without a backup, or failing to preserve unrelated settings;
- token or secret leakage in logs, exports, config previews, crash output, or MCP responses;
- command injection caused by how the workbench constructs or passes arguments beyond the user's explicitly registered command.

## Out of scope

- **User-registered commands are trusted code.** Scripts and commands run with the current Windows account's privileges. The workbench is a launcher, not a sandbox. A malicious command that a user deliberately registers is not a workbench vulnerability.
- **Same-user local attackers.** An attacker who can already read the user's files, memory, or Windows Credential Manager has capabilities outside the workbench's threat model.
- **Physical access or compromised Windows accounts.**
- **Third-party clients** (Trae, Codex, MCP client implementations) and third-party dependencies. Report those to their maintainers; we still welcome a heads-up if the workbench's integration increases impact.
- **Denial of service by launching intentionally heavy user commands.**
- **Social engineering or misleading documentation** without a technical security impact.

## Security model summary

- The MCP HTTP service listens only on `127.0.0.1` and validates `Host` and `Origin`.
- Every request requires a bearer token stored in Windows Credential Manager.
- Tokens are masked in UI previews, exports, and logs.
- Summary APIs omit command text and environment values; sensitive environment values are masked in details and guides.
- Client config writes create a backup first, merge only the workbench section, and use atomic replacement.
- File artifacts are references only. Trash and purge operate on workbench records, not disk files.
- The app does not include telemetry, analytics, remote update checks, or remote API calls.

## Safe harbor

We will not pursue legal action against researchers who:

- act in good faith and avoid privacy violations, data destruction, and service disruption;
- test only on their own machines or with explicit authorization;
- give maintainers reasonable time to fix an issue before public disclosure;
- do not access or retain data that does not belong to them.

## Disclosure

We aim to acknowledge reports within a reasonable time, confirm the issue, prepare a fix, and credit reporters who wish to be named. Please coordinate public disclosure with the maintainers after a fix is available.

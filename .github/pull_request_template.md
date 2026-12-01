## Summary

<!-- What changes and why. One logical change per pull request. -->

## Testing

<!-- Tests added or run, and anything not verified. -->

## Security checklist

Required when the change touches a security-sensitive path (see "Security Review" in
[CONTRIBUTING.md](../CONTRIBUTING.md)): `skills/`, `hooks/`, `installer/`, `modules/`, `runtime/`,
`rules/`, `context/`, `runbooks/`, `scripts/`, `.github/`, `.mcp.json`, manifests, `AGENTS.md`,
`CLAUDE.md`. Otherwise write `n/a`. For each item, tick it or write `n/a` with a reason.

- [ ] **Secrets:** no tokens, keys, passwords or connection strings, including in examples, fixtures, tests and docs.
- [ ] **Internal data:** no internal hostnames, URLs, tenant or customer names, ticket links, personal names or e-mail addresses.
- [ ] **Command execution:** every command a skill, hook or script runs is listed below; untrusted input is quoted or validated.
- [ ] **Network calls:** every new host, URL, MCP server or download is listed below, pinned and checksum-verified.
- [ ] **Prompt-injection exposure:** text read from pages, files, tickets or tool output is treated as data and cannot choose a command, path, recipient or permission; destructive steps keep a user confirmation.

Commands and network calls introduced (or `none`):


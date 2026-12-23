# Decision: the RCA agent's skills and knowledge base stay in the public repository

**Status:** accepted · **Scope:** `toolkit/skills/rca-*`, `toolkit/mcp/rca/`, `plugins/rca/`

## The question

The RCA agent investigates configuration incidents. Its knowledge base describes how compilation, feature flags,
system settings and package installation fail in Creatio, and how to tell a cause from its consequence. Should
that text be public, or live in a private repository?

## The decision

It stays public, under the same rules as the rest of the toolkit.

- **It has to reach the reader.** The plugin runs on the developer's machine, and the skills are plain Markdown
  there. A private source repository would not hide text that every installation receives.
- **It describes behaviour an administrator already sees:** error signatures, log records and settings of their own
  site.
- **It gives no access.** The agent reads a site as the signed-in user, through the OAuth application an
  administrator creates. Nothing in these folders holds an address, an account or a secret.

## What must not go in

- A customer's name, site address, record, log excerpt or quote. An incident becomes a rule only after it is
  rewritten with placeholder names.
- An unfixed vulnerability, or steps that turn a failure into access. Report those as
  [`SECURITY.md`](../SECURITY.md) describes.
- Text copied from an internal wiki, ticket or chat.

`tests/test_internal_data.py` refuses known internal address shapes. The rest is for the reviewer: these folders
have security code owners in `.github/CODEOWNERS`.

## When to reopen this

If the knowledge base needs content from the second list to stay useful, that content goes to a private source and
the public skill says it is not covered.

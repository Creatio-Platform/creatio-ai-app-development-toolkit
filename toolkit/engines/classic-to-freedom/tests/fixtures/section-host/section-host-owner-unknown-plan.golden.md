### Questions before approval

> Only you can answer these, and the build needs the answers: a behaviour choice on a page, a change outside the target package or to the whole object, a page that writes data when it opens, a dashboard shown inside a page, who may see a dashboard, a dashboard an earlier migration already decided, an existing section record this plan could re-point, an existing Freedom page this plan reuses, whether to build a hover preview card. They are asked before you approve the plan, the independent ones together; an open one keeps the plan from being approved.

| # | Question | Kind | Pages | Answer |
| --- | --- | --- | --- | --- |
| 1 | The section record 5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d (Code Membership) is carried by no data binding on this stand, so its owner is unknown — a package installed on another site may bind it (it was created 2026-03-02 09:15, during the install of the customer's packages) and opens Membership_ListPage (no schema on this stand) and Membership_FormPage (no schema on this stand). Re-point it to UsrMembership_ListPage and UsrMembership_FormPage from the package AcmeWork (then two packages carry one menu record, and the one installed last decides which pages it opens), or leave it as it is and register a new section record (the default, recommended)? | Existing section record | `section` | D1 — a new section record |

### Main scope
| Classic | Freedom target | Call |
| --- | --- | --- |
| MembershipSection (list page) | `UsrMembership_ListPage` on ListPageV3Template | Create |
| Membership form page | `UsrMembership_FormPage` (existing — the section card) | Reuse (section card) |
| Section registration | a NEW section record in `AcmeWork` | Register (own task) |
> **Section host** (`placement.sectionHost.mode = section-host`): a new list page is built and registered as a Freedom section for this object. The record page `UsrMembership_FormPage` already exists and is the section's card for add and edit: its items are NOT planned again here (set `sectionHost.rebuildCard: true` to rebuild it). The section registration — the section record and its data binding in `AcmeWork` — is its own deliverable and task (see **Section registration**). The existing section record(s) `5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d` (owner unknown — no data binding on this stand carries it) are not re-pointed or re-bound.


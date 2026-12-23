### Questions before approval

> Only you can answer these, and the build needs the answers: a behaviour choice on a page, a change outside the target package or to the whole object, a page that writes data when it opens, a dashboard shown inside a page, who may see a dashboard, a dashboard an earlier migration already decided, an existing section record this plan could re-point, an existing Freedom page this plan reuses, whether to build a hover preview card. They are asked before you approve the plan, the independent ones together; an open one keeps the plan from being approved.

| # | Question | Kind | Pages | Answer |
| --- | --- | --- | --- | --- |
| 1 | The section record 7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b (Code Membership) belongs to the package AcmeMembership and opens Membership_ListPage and Membership_FormPage. Re-point it to UsrMembership_ListPage and UsrMembership_FormPage from the package AcmeWork (then two packages carry one menu record, and the one installed last decides which pages it opens), or leave it as it is and register a new section record (the default, recommended)? | Existing section record | `section` | D1 — a new section record |

### Main scope
| Classic | Freedom target | Call |
| --- | --- | --- |
| MembershipSection (list page) | `UsrMembership_ListPage` on ListPageV3Template | Create |
| Membership form page | `UsrMembership_FormPage` (existing — the section card) | Reuse (section card) |
| Section registration | a NEW section record in `AcmeWork` | Register (own task) |
> **Section host** (`placement.sectionHost.mode = section-host`): a new list page is built and registered as a Freedom section for this object. The record page `UsrMembership_FormPage` already exists and is the section's card for add and edit: its items are NOT planned again here (set `sectionHost.rebuildCard: true` to rebuild it). The section registration — the section record and its data binding in `AcmeWork` — is its own deliverable and task (see **Section registration**). The existing section record(s) `7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` (package AcmeMembership) are not re-pointed or re-bound.


#### Section actions from replacing layers
> Packages that replace a section base schema change the Actions and View menus of every Classic list, this one included. The section does not declare these; each is decided on its own.

| Package | Replaces | Action | Freedom |
| --- | --- | --- | --- |
| AcmeOverride | BaseDataView | changed element `AddFolderButton` | ⚠ decide in ⚠ Confirm `[list-inherited-action] AcmeOverride · BaseDataView` |
| AcmeOverride | BaseDataView | menu or visibility member `getIsFoldersVisible` | ⚠ decide in ⚠ Confirm `[list-inherited-action] AcmeOverride · BaseDataView` |
| Vendor.GroupEdit | BaseSectionV2 | menu item `editSelectedRecords` (caption `EditSelectedRecordsCaption` · enabled by `isAnySelected`) | ⚠ decide in ⚠ Confirm `[list-inherited-action] Vendor.GroupEdit · BaseSectionV2` |
| Vendor.Reload | BaseSectionV2 | button `ReloadDataButton` (under `ReloadDataContainer`) | ⚠ decide in ⚠ Confirm `[list-inherited-action] Vendor.Reload · BaseSectionV2` |

- **Replacing layers that change no action:** Vendor.Phone (BaseSectionV2)
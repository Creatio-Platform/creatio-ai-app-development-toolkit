# Process steps that open a record of the migrated object

An *Open edit page* step of a process or a case names an object and a record. Which page it shows is decided when the
step opens, by the object's own page settings — its UI type, its Freedom page per record type and its default page. The
page stored in the step does not choose it, so never change the step. The record type stored in the step does: a record
whose type has changed since still opens the page of the step's type.

**Creating the Freedom section already switches these steps**, the ones that wait included, after the next reload of the
browser page. A tab that is already open stays Classic. So find the steps and ask BEFORE `create-app` or
`create-app-section`.

## Discovery

1. Search with `find-process-page-usages` (`clio-run`, arguments from `get-tool-contract`): the object in `object-names`, `openEditPage` in
   `element-types`, and `continue-from` until `complete: true`. When clio has no such command, ask the user which processes
   and cases open a record of the object. Tasks, calls and e-mails are records of `Activity` and are not listed. Record the type a step
   stores (`page-type-uid` in the reply) as its `type`, by the name used in `types`; leave it out when there is none.
2. Read the object's settings as they WILL be after the migration: the UI type (the object's own, or the system setting when
   it has none), the column that tells the record types apart in Classic and in Freedom, the default Freedom page, and for each
   type its Freedom page, who it is registered for, and its Classic page.
3. Read the page registrations the object has now, and save them in the migration folder: the rollback needs them.
4. Record it:

```json
"openEditPage": {
  "resolved": true,
  "evidence": "find-process-page-usages, complete",
  "search": { "complete": true, "unreadable": 0 },
  "steps": [
    { "kind": "process", "name": "UsrClaimProcess", "element": "EditClaim", "mode": "edit", "type": "Damage" },
    { "kind": "case", "name": "UsrClaimCase", "element": "AddClaim", "mode": "add", "type": "Damage" }
  ],
  "object": {
    "uiType": "freedom", "newShell": false, "defaultPage": "UsrClaim_FormPage",
    "typeColumn": { "classic": "UsrType", "freedom": "UsrType" },
    "types": [
      { "name": "Damage", "freedomPage": "UsrDamage_FormPage", "audience": "employees", "classicPage": "UsrDamagePage" },
      { "name": "Loss", "freedomPage": null, "classicPage": "UsrLossPage" }
    ]
  },
  "relatedPagesBefore": "empty",
  "consent": "pending"
}
```

`audience` is `employees`, `external` or `role`. `relatedPagesBefore` is `empty`, `with-default` or `without-default`: a
set without an untyped default page cannot be written back, so the plan does not offer that rollback. With no step, record
`"steps": []`; nothing is asked. A plan that creates a section is incomplete until this block is recorded.
`typeColumn` keeps `null` on the side that has no type column.

## What the plan says

| Settings after the migration | What a step opens for a record type |
| --- | --- |
| the type has a Freedom page for employees, the same type column as in Classic | that page |
| no Freedom page for employees, the same type column | its Classic page |
| another type column than in Classic, or a type column on one side only | the default page, for every type: all Classic pages of the object go out of use |
| no page of the above | nothing — ⛔ the plan is incomplete |

The plan is also incomplete while the UI type is unread or stays Classic, the default page is missing (a record with no
type needs it, also when every type has a page), the type column is not recorded, or the search did not finish.

**Consent.** One question per object, with the plan: it lists the processes and cases and says that waiting steps switch
too. Record `approved` or `declined`; the answer does not move the plan version. `declined` is the user's own refusal: nothing
is created for the object. Record it and run `--plan` again: the plan and the checklist then hold only these steps, and no other open point keeps the
plan incomplete. `--tasks` refuses to cut a build, and to continue one that was cut before the refusal. The one row left is that the object stays
Classic: check it with `--verify --built <file>`, without `--tasks`.

**Rollback** is printed with the plan: set the UI type back to Classic, which works while the Classic pages are registered.
Restoring the page registrations alone reaches a browser only after the site's configuration data changes as well.

## Build and verify

A step ends only after ONE `crt.SaveRecordRequest`. `clicked` written as a list, even a list of one, saves the record and leaves the step
waiting with no message. Put every other action of Save into a handler of `crt.SaveRecordRequest`. Keep the name `SaveButton`: the
shell always shows a button of that name in a process step, and a rule can hide any other.

**A step that adds a record leaves its type empty.** The step's type only chooses the page; the list's *New* button fills the
type column, a process step does not. A type field that is required and read-only then blocks Save, and the step can never
end. So each per-type page fills its own type on a new record. Read the id from the project's constants:

```js
{
  request: "crt.HandleViewModelInitRequest",
  handler: async (request, next) => {
    const result = await next?.handle(request);
    const { $context } = request;
    if ((await $context["CardState"]) === "add" && !(await $context["PDS_UsrType"])) {
      await $context.set("PDS_UsrType", { value: UsrClaimConstants.type.loss, displayValue: "Loss" });
    }
    return result;
  }
}
```

A page that serves several types cannot know the step's type: keep the type field editable there for a new record.

Register the type pages before the stand check. A browser session that has already read the registrations keeps opening the
default page for every type, also after a reload. When a step shows the default page although the type has its own, run the
refresh call that `create-app` and `create-app-section` print in `next-step` in that tab, then open the site in a new tab.

Write the state after the change into `<migration-folder>/process.json` as `openEditPage`: the fields of `object` above,
read again (also after a refusal), plus `"opened": [{ "mode": "add", "type": "Damage", "page": "UsrDamage_FormPage", "completed": true, "savedType": "Damage" }]` — one
opened and saved step for each mode the processes use, with the step's type and the page it showed. For `add` read the saved
record and write its type as `savedType`.

| Row | ✅ when |
| --- | --- |
| object settings | the UI type is Freedom, the user agreed, the default page and the page of every record type are the planned ones, and no other type has a page of its own. After a refusal: the UI type was read and is Classic |
| Save, on each form page a step can open | a `crt.Button` sends one `crt.SaveRecordRequest` |
| type of a new record, on each per-type page a step adds a record with | the page's code fills the type column, or a record a step added was saved with that type. For a page that is no form of the run only the saved record counts |
| stand check | a step of each mode was opened, showed a planned page, was saved, and ended |

When the section reuses an existing card, the settings and the stand check are rows of the section registration, and the card has no Save row: check its Save by hand.

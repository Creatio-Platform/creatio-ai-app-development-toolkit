# A total that follows the rows of a list on a real page

A Freedom UI page (`page.js`) shows a parent record and the list of its items. The client module `UsrRowChangeTotals`
(`totals-module.js`) holds the code of `UsrAmount`: it is the module of the guide `page-schema-list-row-changes`. A row
has a total, and the parent keeps the sum three times, each kept up to date in another way. `item-page.js` and
`item-mini-page.js` edit one item. Synthetic objects and records, no customer data.

| Column | The page recalculates it when |
|---|---|
| `UsrAmount` | the platform sends the event of the changed row, or one of the requests runs that change rows without an event |
| `UsrAmountReload` | the list reloads (`crt.LoadDataRequest`, `loadType: "reload"`) |
| `UsrAmountCompare` | the list's rows differ from the ones the page remembers |

`trials.json` holds the trials in the order they ran, on a local Creatio 10 stand in Chrome. `before` and `after` are the
sums of the rows; `event`, `reload` and `compare` are the three totals after the change; `log` is what the page wrote down
during the trial, in order. The trials marked `module` ran with the code in the client module, the others
with the same steps inside the page's handlers. The totals start equal to `before`, in the trial marked
`withoutDeleteHandler` at 830, 810 and 810. In each trial the page and the database showed the same total. After the page was opened again both still showed it; the trial marked
`withoutDeleteHandler` was not opened again.

| Change of a row | Trials | Event sent | `UsrAmount` | `UsrAmountReload` | `UsrAmountCompare` |
|---|---|---|---|---|---|
| saved on its own page | 3 | `update` | right | wrong | right |
| saved on its mini page | 3 | `update` | right | wrong | right |
| added | 7 | `create` | right | wrong | right |
| deleted by a button of the page | 6 | `delete` | right | wrong | right |
| deleted with the row's menu | 8 | `delete` | right | wrong | right |
| deleted with the list's toolbar | 3 | none | right | wrong | right |
| several rows deleted with the toolbar | 3 | none | right | wrong | right |
| all rows deleted with the toolbar | 1 | none | right | wrong | right |
| deleted with the toolbar, without a `crt.DeleteRecordsRequest` handler | 1 | none | wrong | wrong | right |
| deleted by a button of the page after the server refused it once | 1 | `delete` | right | wrong | right |
| the same with a page that remembers the deleted rows | 1 | `delete` | wrong | wrong | right |
| edited in the list, saved with Save all | 3 | none | right | wrong | wrong |
| edited in the list, saved with the page | 3 | none | right | wrong | wrong |
| a row added to another parent | 3 | `create` | unchanged | unchanged | unchanged |

- No handler of the list's reload ran in any trial (`log`). After a change the platform reads the row again with a
  `crt.LoadDataRequest` of `loadType: "load"`, and it sends that request without `scopes`, so it does not reach the page's
  own handlers. `run-mapper-row-change.mjs` runs the handlers of `page.js` under that rule: a reload sent with the page's
  scope does recalculate `UsrAmountReload`.
- The event of an added row comes for the rows of every parent, so the handler asks whether the row belongs to the record.
  `modelEvent.modelId` is not the row's `Id`; `modelEvent.payload.primaryAttributesValues` holds it.
- The event also comes for the page's own record when the total is written, so the handler answers the list's data source
  only.
- A delete with the row's menu or with a button of the page sends the event and runs `crt.DeleteRecordsRequest`, in either
  order (`log`). Each of the two calculates the total, so it is calculated twice with the same result. The trials marked
  `remembersDeletes` and `eventFirstOnly` ran with a module that kept the ids of deleted rows to calculate once.
- Such a module loses a delete. The server refused to delete a row another record referred to, and
  `crt.DeleteRecordsRequest` still returned `true`, so the page remembered the row. After the reference was gone the same
  row was deleted, and the page skipped the calculation: the `DeleteAfterRefusal` trial marked `remembersDeletes`.
- The list's toolbar deletes by filter: its request has no `recordIds`, also for one row.
- Saving only the parent, and answering No to the question of a delete, recalculated nothing.

- When a save of rows edited in the list fails for one of them, the platform answers `false` and the others are saved. So
  `page.js` calculates for any answer of the two saves. The recorded trials ran with handlers that asked for a true one.

Not tried: a save where one of the edited rows fails, sorting the list, a delete of several rows where the platform refuses some of them, a delete of more rows
than the system setting `DefaultNumberItemsReturned`, and rows changed by the server or by another user.

`trial.js` repeats the test in a browser: it prints `FAIL` for a way whose total was wrong. It needs a running Creatio with
the two objects, two parent records with items, the module and the three pages, so CI does not run it. The trials were made with its
functions; the changes made by hand in the list were made with mouse and keyboard.

`run-mapper-row-change.mjs` holds the toolkit to it: the handlers of `UsrAmount` close the row of the built page, those of
the other two columns leave it open.

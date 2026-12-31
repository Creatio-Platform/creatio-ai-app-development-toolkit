# A list that loses rows on a real page

A Freedom UI page (`page.js`) shows a list of 8 records of the object `UsrReloadRaceRow` (`UsrName`, `UsrIsActive`,
`UsrRun`), named `Row 1` to `Row 7` and `Row 8 (never written)`. Each button updates rows 1 to 7 in turn with
`sdk.Model`; the last row is not touched. Synthetic object and records, no customer data.

| Button | After the updates | Trials | List lost rows |
|---|---|---|---|
| A | `crt.LoadDataRequest`, `loadType: "reload"` | 9 | 8 |
| B | the same with `useLastLoadParameters: true` | 9 | 8 |
| C | nothing | 9 | 0 |

`trials.json` holds the 27 trials in the order they ran, on a local Creatio 10 stand in Chrome. `least` is the smallest
number of rows seen during a trial, `left` the rows at its end, `lastReads` the last three reads of the list. In each of the
16 trials that lost rows one row was left, `Row 8`, the one nobody updated. The database kept all 8 records.

The reads show why. The page reads the updated rows again by itself. The reload that follows is aborted, and the list then
asks for the next page from offset 7, which returns only the last row. In the two trials of A and B that kept the rows,
the reload was not aborted.

`trial.js` repeats the test in a browser: it prints `FAIL` for a button whose list lost rows. It needs a running Creatio
with the object, its 8 records and the page, so CI does not run it. `trials.json` was counted with the same steps. A
separate run of the script with 5 rounds printed:

```text
FAIL A: the list lost rows in 4 of 5 trials
FAIL B: the list lost rows in 4 of 5 trials
PASS C: the list lost rows in 0 of 5 trials
```

`run-mapper-list-reload.mjs` holds the toolkit to it: the code of buttons A and B is reported, the code of C is not.

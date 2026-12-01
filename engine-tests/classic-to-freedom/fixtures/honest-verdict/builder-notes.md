Browser checks: 1 — loads clean
- Existence check before the create: `list-pages` package `Sales` (41 pages) and `list-pages` `*Order*` found only the
  Classic `OrderPage` (parent `BasePageV2`) and no Freedom counterpart, so nothing was duplicated.
- Every Classic filter is copied unchanged, with disabled items kept disabled; only designer metadata (className, key, captions) was dropped.
- Verifier gap (row 2): the captions are localized, the engine matches ASCII only
- Check on stand (row 2): open the page in Ukrainian → every caption is translated
- Verifier gap (row 3): the related list is named after its detail, not the entity
- Check on stand (row 3): open the Products tab → the related list shows the order's products
- Verifier gap (row 4): the tab caption comes from a resource the bundle does not carry
- Check on stand (row 4): open the page → the second tab reads "Delivery"

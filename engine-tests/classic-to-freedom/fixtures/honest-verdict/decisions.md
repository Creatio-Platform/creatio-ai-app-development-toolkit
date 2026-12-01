# Decisions

## D3 — Row features of the order lists are not ported
- Kind: answer
- Decided by: user
- Asked: Port "Edit selected records" (product history, order limits) and the row colours (product history) as in Classic, or not?
- Classic source: OrderPage details ProductHistoryDetail, OrderLimitDetail (plan ⚠ Confirm [detail-feature])
- Quote: "not ported"

## D4 — "Delivery type" and "Payment type" are dropdown lists
- Kind: answer
- Decided by: user
- Asked: On the product card both fields open a selection window, as in Classic. (a) keep the window; (b) switch both to a dropdown list.
- Classic source: task notes of the UI-guidelines review (Classic lookup columns of OrderProduct)
- Quote: "b"
- Plan question: build-only — raised by the UI-guidelines review

## D7 — D3 asked again with the Classic fact corrected: row features stay unported
- Kind: answer
- Decided by: user
- Asked: Correction of D3: in Classic "Edit selected records" exists only on the product history list (OrderLimitDetail removes it from the limits list). Still not ported?
- Classic source: OrderLimitDetail addRecordOperationsMenuItems (removes the editSelectedRecords item)
- Re-asks: D3
- Quote: "still not ported"
- Plan question: build-only — re-ask after premise:D3 was ruled false

## D8 — D4 asked again with the Classic fact corrected: dropdowns stay as built
- Kind: answer
- Decided by: user
- Asked: Correction of D4: in Classic both fields on the product card are already dropdown lists, not selection windows. Keep the dropdowns as built?
- Classic source: OrderProductPage diff (DeliveryType, PaymentType contentType 3)
- Re-asks: `D4`
- Quote: "keep"
- Plan question: build-only — re-ask after premise:D4 was ruled false

## D19 — Order rules deferred to the backlog
- Kind: answer
- Decided by: user
- Asked: Defer the two order rules to the backlog?
- Quote: "defer"

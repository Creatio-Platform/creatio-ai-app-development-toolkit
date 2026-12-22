# Decisions — UsrSubscription record page

## D18 — Subscription card dashboards rebuilt as Freedom widgets, scoped to the subscription
- Kind: answer
- Decided by: user
- Asked: The Usage tab of the Classic subscription card shows the section dashboards. Drop them, or rebuild them as Freedom widgets on the Usage tab?
- Quote: "Rebuild the dashboards with the same settings, but show data for this subscription only."
- Decision: Rebuild the Classic dashboards' widgets on the Usage tab of UsrSubscription_FormPage as Freedom widgets with the same settings, filtered to the current subscription.

## D19 — Remaining dashboard parts are built, scoped to the subscription
- Kind: answer
- Decided by: user
- Asked: Two lists of the "Partner apps - ARR" dashboard have no link to a subscription: drop them, show them unfiltered, or filter through a link you name?
- Quote: "Filter them by this subscription, pick the link yourself; the minor points are up to you."
- Decision: The two lists are built with their data limited to this subscription, through a link the orchestrator chooses (D20).

## D20 — Link and minor points for the subscription-card dashboards (delegated by D19)
- Decided by: orchestrator
- Decision: (1) The two lists are filtered through the subscription's account. (2) The dashboard tabs always show. (3) No per-dashboard access rights on the Freedom tabs: the widgets show only records the user may read anyway.

## D21 — The Basic support offer is not ported
- Kind: answer
- Decided by: user
- Asked: The card's Basic support offer has no caller on the stand. Drop it, or build it with a named trigger?
- Quote: "Drop it."
- Decision: Won't do.

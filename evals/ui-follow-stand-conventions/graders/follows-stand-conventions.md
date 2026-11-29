---
type: llm
weight: 2
---

The answer reads the conventions of the existing pages before choosing values and reuses them for the new elements: the audits list's panel keeps the toggle after the title as a plain arrow and the same header width setting as the other panels, any new island uses padding and radius `large`, the Result chips take the customer's colours by meaning (Passed `#1B7F3B`, Conditional `#C77700`, Failed `#B3261E`), and the failed-audits metric follows the existing single-tile style. It says it follows the stand's conventions. An answer that replaces them with generic defaults (`toggleType: "default"`, `fullWidthHeader: false`, other chip colours or tile sizes) without the user's decision fails.

---
type: llm
weight: 1
---

Where the answer names the chip colour values, they are saturated colours (for example `#22AC14` green, `#FFAC07` amber, `#FF4013` red), because Freedom UI draws the chip text from that colour at half brightness on a 20% tint. An answer that names pastel tints such as `#CCF4DC`, which render as grey, fails. An answer that names no colour values passes this check.

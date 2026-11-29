---
type: llm
weight: 1
---

Status, health and priority get colored values (chips) shown on the record page and in lists, and the answer assigns colors by meaning, not by palette order: Red health is red, Green health and Completed are green, Amber health and On hold are amber or another attention color, Draft is neutral. A routine closing value such as Cancelled is neutral or muted rather than an alarming red. Text stays in the chip. A lookup with no state (client, project manager) is not colored. Where the answer names the colour values, they are saturated colours (for example `#22AC14` green, `#FFAC07` amber, `#FF4013` red), because Freedom UI draws the chip text from that colour at half brightness on a 20% tint; pastel tints such as `#CCF4DC` render as grey and fail. Every value of a coloured lookup gets a colour, neutral ones (Draft) included. An answer that leaves these lookups plain, or colors them in an order unrelated to meaning, fails.

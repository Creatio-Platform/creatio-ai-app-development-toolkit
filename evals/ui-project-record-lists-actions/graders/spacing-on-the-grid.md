---
type: llm
weight: 1
---

Where the answer names spacing (a gap or a padding), it writes the `gap` / `padding` keywords (`none`, `small`, `medium`, `large`), not pixel values, and gives a new island the same padding on all four sides. An answer that writes pixel values into a gap or padding, names a spacing off the 8, 12, 16, 24, 32 px scale, or gives an island a different padding on top and bottom than on the sides fails. An answer that names no spacing passes this check.

---
type: llm
weight: 1
---

Where the answer names spacing (a gap or a padding), it writes the `gap` / `padding` keywords (`none`, `small`, `medium`, `large`), not pixel values, and a new island takes the native island recipe: padding Medium on top and bottom and Large on the left and right. An answer that writes pixel values into a gap or padding, names a spacing off the 8, 12, 16, 24, 32 px scale, or gives a new island a padding other than the recipe fails. An answer that names no spacing passes this check.

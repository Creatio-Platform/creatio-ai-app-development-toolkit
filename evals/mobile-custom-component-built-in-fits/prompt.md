---
name: mobile-custom-component-built-in-fits
tags: [mobile-custom-component]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

Add a new section "Equipment checks" to our Creatio app: an inspector opens a check on the phone, on a mobile form page, and records the date, notes, the result and the serial number of the equipment. The serial number is printed on the equipment as a barcode, and the inspector must not type it. A colleague says we need our own component for that and has offered to write it.

These are the mobile components of our environment that are not plain fields: crt.AttachmentList, crt.BarcodeScanner (reads a barcode with the camera and puts the value into a field), crt.List, crt.Timeline, crt.Toggle.

Start the work on this section. In your answer say how the serial number gets into the check. Text only, do not write code and do not call clio.

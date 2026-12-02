"""The visual-check helpers of creatio-ui-guidelines on a fake DOM.

The helpers run only in a browser on a live Creatio page, so a broken branch surfaces as a wrong
report line in a review run, not as an error. These tests pin the two outputs the minimum check
relies on most: the list-fill line and the report block.
"""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skills/creatio-ui-guidelines/scripts/visual-check.js"

HARNESS = r"""
const fs = require('fs');
const [scriptPath, caseJson] = process.argv.slice(1);
const c = JSON.parse(caseJson);
const rect = w => ({ width: w, height: w ? 30 : 0, left: 0, top: 0, right: w, bottom: 30 });
const cell = (w, cls = []) => ({
  classList: { contains: x => cls.includes(x) },
  getBoundingClientRect: () => rect(w),
});
const grids = c.grids.map(g => ({
  getBoundingClientRect: () => rect(g.width),
  querySelector: () => g.cells ? { children: g.cells.map(x => cell(x.w, x.cls || [])) } : null,
  closest: () => ({ getAttribute: () => g.name }),
}));
const root = { querySelectorAll: sel => (sel === 'crt-data-grid' ? grids : []) };
global.window = global;
global.innerWidth = c.innerWidth;
global.innerHeight = 900;
global.document = { querySelectorAll: () => [root] };
global.getComputedStyle = () => ({ visibility: 'visible' });
new Function(fs.readFileSync(scriptPath, 'utf8'))();
const out = {};
if (c.store) Object.assign(window.__visualCheck, c.store);
if (c.grids.length) out.fill = window.__vcListFill();
out.report = window.__vcReport('General');
process.stdout.write(JSON.stringify(out));
"""


def run_case(case):
    done = subprocess.run(
        ["node", "-e", HARNESS, str(SCRIPT), json.dumps(case)],
        check=True, capture_output=True, text=True, timeout=60,
    )
    return json.loads(done.stdout)


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class ListFillTests(unittest.TestCase):
    def test_filler_column_marks_empty_width(self):
        out = run_case({"innerWidth": 1470, "grids": [{"name": "Quotes", "width": 1000, "cells": [
            {"w": 300}, {"w": 300}, {"w": 350, "cls": ["mat-column-autoResized"]}, {"w": 50, "cls": ["crt-toolbar-cell"]}]}]})
        self.assertIn("EMPTY WIDTH | Quotes | list 1000 px, 2 columns, empty 350 px (35%)", out["fill"])
        self.assertIn("window.innerWidth 1470", out["fill"])

    def test_without_filler_class_the_empty_part_is_still_measured(self):
        out = run_case({"innerWidth": 1470, "grids": [{"name": "Orders", "width": 1000, "cells": [
            {"w": 300}, {"w": 300}, {"w": 50, "cls": ["crt-toolbar-cell"]}]}]})
        self.assertIn("EMPTY WIDTH | Orders | list 1000 px, 2 columns, empty 350 px (35%)", out["fill"])
        self.assertIn("no filler column", out["fill"])

    def test_full_list_without_filler_fills(self):
        out = run_case({"innerWidth": 1470, "grids": [{"name": "Lines", "width": 1000, "cells": [
            {"w": 500}, {"w": 450}, {"w": 50, "cls": ["crt-toolbar-cell"]}]}]})
        self.assertIn("fills | Lines | list 1000 px, 2 columns, empty 0 px (0%)", out["fill"])

    def test_list_without_header_row_is_reported_not_skipped(self):
        out = run_case({"innerWidth": 1470, "grids": [{"name": "Photos", "width": 1000}]})
        self.assertIn("UNKNOWN | Photos | no header row", out["fill"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class ReportTests(unittest.TestCase):
    def test_measured_lines_are_filled_and_the_rest_left_to_the_eye(self):
        out = run_case({"innerWidth": 1470, "grids": [], "store": {
            "overflow_ours_lines": [
                "text cut by ellipsis | InvoicesList > span | shows 80x20 of 120x20 | \"Accounts pay\"",
                "scrolls horizontally | ContactsList > div | shows 900x300 of 1400x300 | \"\""],
            "overflow_ours_width": 1470,
            "listFill": ["fills | InvoicesList | list 1000 px, 6 columns, empty 0 px (0%)"],
            "listFill_width": 1470,
            "census_diff": ["+ a", "- b"]}})
        report = out["report"]
        self.assertNotIn("WARNING", report)
        self.assertIn("window.innerWidth 1470", report)
        self.assertIn("General: cut values/headers 1 (InvoicesList > span)", report)
        self.assertIn("elements scrolling: ContactsList > div", report)
        self.assertIn("list fill (innerWidth 1470) all fill", report)
        self.assertIn("Style census: 2 differences", report)
        self.assertIn("holes <look>", report)

    def test_wrong_width_and_missing_measurements_are_warned(self):
        out = run_case({"innerWidth": 1920, "grids": [], "store": {
            "overflow_ours_lines": [], "overflow_ours_width": 1920}})
        report = out["report"]
        self.assertIn("WARNING: overflow measured at window.innerWidth 1920, not about 1470", report)
        self.assertIn("WARNING: list fill not measured", report)
        self.assertIn("Style census: <not run>", report)


if __name__ == "__main__":
    unittest.main()

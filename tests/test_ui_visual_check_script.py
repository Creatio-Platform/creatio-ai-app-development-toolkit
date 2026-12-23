"""The visual-check helpers of creatio-ui-guidelines on a fake DOM.

The helpers run only in a browser on a live Creatio page, so a broken branch surfaces as a wrong
report line in a review run, not as an error. These tests run the helpers in the order the minimum
check runs them (reference, then ours, then the report) and pin what the report block prints from
their measurements: cuts, clipped containers, scrolling lists, list fill, the width check and the
style census.
"""

import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "portable/wrappers/creatio-ui-guidelines"
GUIDE = SKILL / "references/visual-check.md"


def guide_script():
    # the helpers live as the one ```js block of the guide, the text the agent pastes
    blocks = re.findall(r"^```js\n(.*?)^```$", GUIDE.read_text(encoding="utf-8"), re.S | re.M)
    if len(blocks) != 1:
        raise AssertionError(f"visual-check.md must hold exactly one ```js block, found {len(blocks)}")
    script = Path(tempfile.mkdtemp()) / "visual-check.js"
    script.write_text(blocks[0], encoding="utf-8")
    return script


SCRIPT = guide_script()

HARNESS = r"""
const fs = require('fs');
const [scriptPath, caseJson] = process.argv.slice(1);
const steps = JSON.parse(caseJson);
const rect = (w, h = 30) => ({ width: w, height: w ? h : 0, left: 0, top: 0, right: w, bottom: h });
const SIDES = ['top', 'right', 'bottom', 'left'];
const DEFAULTS = {
  'border-radius': '0px', 'box-shadow': 'none', 'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none', 'row-gap': 'normal', 'column-gap': 'normal',
};
for (const s of SIDES) Object.assign(DEFAULTS, {
  [`border-${s}-style`]: 'none', [`border-${s}-width`]: '0px',
  [`border-${s}-color`]: 'rgb(0, 0, 0)', [`padding-${s}`]: '0px',
});
const flat = [];
const element = (spec, host) => {
  const cw = spec.cw ?? 100, ch = spec.ch ?? 30;
  const props = Object.assign({}, DEFAULTS, spec.props || {});
  const el = {
    tagName: spec.tag.toUpperCase(),
    clientWidth: cw, clientHeight: ch,
    scrollWidth: spec.sw ?? cw, scrollHeight: spec.sh ?? ch,
    innerText: spec.text || '',
    getAttribute: a => (a === 'element-name' ? (spec.name ?? null) : null),
    getBoundingClientRect: () => {
      const r = rect(cw, spec.h), x = spec.x ?? 0, y = spec.y ?? 0;
      return Object.assign(r, { left: x, top: y, right: x + r.width, bottom: y + r.height });
    },
    querySelectorAll: () => [],
    _cs: Object.assign({ visibility: 'visible', display: 'block', textOverflow: 'clip',
      overflowX: 'visible', overflowY: 'visible', getPropertyValue: p => props[p] ?? '' }, spec.cs || {}),
  };
  el.closest = () => (spec.name ? el : host);
  flat.push(el);
  const kids = (spec.children || []).map(c => element(c, spec.name ? el : host));
  for (const k of kids) k.parentElement = el;
  el.parentElement = null;
  el.firstElementChild = kids[0] || null;
  el.children = kids;
  return el;
};
const cell = (w, cls = []) => ({
  classList: { contains: x => cls.includes(x) },
  getBoundingClientRect: () => rect(w),
});
const grid = g => ({
  getBoundingClientRect: () => rect(g.width),
  querySelector: () => (g.cells ? { children: g.cells.map(x => cell(x.w, x.cls || [])) } : null),
  closest: () => ({ getAttribute: () => g.name }),
});
let grids = [];
const root = { querySelectorAll: sel => (sel === 'crt-data-grid' ? grids
  : sel === '[element-name]' ? flat.filter(e => e.getAttribute('element-name')) : flat) };
global.window = global;
global.innerWidth = 1470;
global.innerHeight = 830;
global.document = { querySelectorAll: () => [root] };
global.getComputedStyle = el => el._cs || { visibility: 'visible', getPropertyValue: () => '' };
const out = { installed: (0, eval)(fs.readFileSync(scriptPath, 'utf8')) };
out.helpers = Object.keys(global).filter(k => k.startsWith('__vc'));
for (const step of steps) {
  if (step.innerWidth) global.innerWidth = step.innerWidth;
  if (step.innerHeight) global.innerHeight = step.innerHeight;
  if (step.dom) {
    flat.length = 0;
    for (const spec of step.dom.elements || []) element(spec, null);
    grids = (step.dom.grids || []).map(grid);
  }
  if (step.store) Object.assign(window.__visualCheck, step.store);
  if (step.call) out[step.as || step.call] = (0, eval)(step.call);
}
process.stdout.write(JSON.stringify(out));
"""


def run(*steps):
    done = subprocess.run(
        ["node", "-e", HARNESS, str(SCRIPT), json.dumps(list(steps))],
        check=True, capture_output=True, text=True, timeout=60,
    )
    return json.loads(done.stdout)


def el(tag, name=None, children=(), **kw):
    return {"tag": tag, "name": name, "children": list(children), **kw}


def border(width, style, color):
    props = {}
    for side in ("top", "right", "bottom", "left"):
        props.update({f"border-{side}-width": width, f"border-{side}-style": style,
                      f"border-{side}-color": color})
    return props


def scrolling_list(name):
    return el("crt-data-grid", name, [el("div", cw=900, sw=1400, cs={"overflowX": "auto"})])


def fill(name, width, cells):
    return {"dom": {"grids": [{"name": name, "width": width, "cells": cells}]},
            "call": "__vcListFill()", "as": "fill"}


REPORT = {"call": "__vcReport('General')", "as": "report"}


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class InstallTests(unittest.TestCase):
    def test_every_helper_the_guide_names_is_installed(self):
        named = set(re.findall(r"__vc[A-Z]\w*", GUIDE.read_text(encoding="utf-8")))
        out = run()
        self.assertTrue(named)
        self.assertLessEqual(named, set(out["helpers"]))
        for name in named:
            self.assertIn(name, out["installed"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class ListFillTests(unittest.TestCase):
    def test_filler_column_marks_empty_width(self):
        out = run(fill("Quotes", 1000, [
            {"w": 300}, {"w": 300}, {"w": 350, "cls": ["mat-column-autoResized"]}, {"w": 50, "cls": ["crt-toolbar-cell"]}]))
        self.assertIn("EMPTY WIDTH | Quotes | list 1000 px, 2 columns, empty 350 px (35%)", out["fill"])
        self.assertIn("window.innerWidth 1470", out["fill"])

    def test_without_filler_class_the_empty_part_is_still_measured(self):
        out = run(fill("Orders", 1000, [{"w": 300}, {"w": 300}, {"w": 50, "cls": ["crt-toolbar-cell"]}]))
        self.assertIn("EMPTY WIDTH | Orders | list 1000 px, 2 columns, empty 350 px (35%)", out["fill"])
        self.assertIn("no filler column", out["fill"])

    def test_full_list_without_filler_fills(self):
        out = run(fill("Lines", 1000, [{"w": 500}, {"w": 450}, {"w": 50, "cls": ["crt-toolbar-cell"]}]))
        self.assertIn("fills | Lines | list 1000 px, 2 columns, empty 0 px (0%)", out["fill"])

    def test_list_without_header_row_is_reported_not_skipped(self):
        out = run(fill("Photos", 1000, None))
        self.assertIn("UNKNOWN | Photos | no header row", out["fill"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class OverflowTests(unittest.TestCase):
    def test_a_list_that_scrolls_is_named_even_where_the_reference_scrolls(self):
        out = run(
            {"dom": {"elements": [scrolling_list("ReferenceContacts")]},
             "call": "__vcOverflow('reference')"},
            {"dom": {"elements": [scrolling_list("OrdersList")]}, "call": "__vcOverflow('ours')", "as": "ours"},
            {"call": "__vcListFill()"},
            REPORT,
        )
        self.assertIn("ours: 1 overflowing, 0 listed", out["ours"])
        self.assertIn("elements scrolling: OrdersList > div", out["report"])

    def test_clipped_containers_are_counted_unless_the_reference_clips_the_same_way(self):
        tabs = lambda name: el("crt-tabs", name, [el("div", ch=30, sh=48, cs={"overflowY": "hidden"})])
        out = run(
            {"dom": {"elements": [tabs("ReferenceTabs")]}, "call": "__vcOverflow('reference')"},
            {"dom": {"elements": [
                tabs("Tabs"),
                el("crt-expansion-panel", "TermsPanel", [el("div", cw=500, sw=640, cs={"overflowX": "hidden"})]),
            ]}, "call": "__vcOverflow('ours')"},
            {"call": "__vcListFill()"},
            REPORT,
        )
        self.assertIn("General: cut values/headers 0; clipped 1 (TermsPanel > div);", out["report"])
        self.assertNotIn("Tabs >", out["report"])

    def test_ellipsis_cut_is_counted_with_its_component(self):
        out = run(
            {"dom": {"elements": [el("crt-data-grid", "InvoicesList", [
                el("span", cw=80, sw=120, text="Accounts payable", cs={"textOverflow": "ellipsis"})])]},
             "call": "__vcOverflow('ours')"},
            {"call": "__vcListFill()"},
            REPORT,
        )
        self.assertIn("General: cut values/headers 1 (InvoicesList > span); clipped 0;", out["report"])
        self.assertIn("elements scrolling: none", out["report"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class ReportTests(unittest.TestCase):
    def test_measured_lines_are_filled_and_the_rest_left_to_the_eye(self):
        out = run({"store": {
            "overflow_ours_lines": [
                "text cut by ellipsis | InvoicesList > span | shows 80x20 of 120x20 | \"Accounts pay\""],
            "overflow_ours": [
                {"line": "scrolls horizontally | ContactsList > div | shows 900x300 of 1400x300 | \"\""}],
            "overflow_ours_width": 1470,
            "listFill": ["fills | InvoicesList | list 1000 px, 6 columns, empty 0 px (0%)"],
            "listFill_width": 1470,
            "census_diff": ["+ a", "- b"],
            "spacing": []}}, REPORT)
        report = out["report"]
        self.assertNotIn("WARNING", report)
        self.assertIn("window.innerWidth 1470", report)
        self.assertIn("General: cut values/headers 1 (InvoicesList > span); clipped 0;", report)
        self.assertIn("elements scrolling: ContactsList > div", report)
        self.assertIn("list fill (innerWidth 1470) all fill", report)
        self.assertIn("Style census: 2 differences", report)
        self.assertIn("spacing on the scale, islands on the recipe", report)
        self.assertIn("holes <look>", report)

    def test_only_a_window_from_1440_to_1600_is_the_check_width(self):
        for width, off in ((1280, True), (1439, True), (1440, False), (1470, False),
                           (1600, False), (1601, True), (1920, True)):
            with self.subTest(width=width):
                report = run({"store": {
                    "overflow_ours_lines": [], "overflow_ours": [], "overflow_ours_width": width,
                    "listFill": [], "listFill_width": width}}, REPORT)["report"]
                overflow = f"WARNING: overflow measured at window.innerWidth {width}, not about 1470"
                lists = f"WARNING: list fill measured at window.innerWidth {width}, not about 1470"
                for warning in (overflow, lists):
                    (self.assertIn if off else self.assertNotIn)(warning, report)

    def test_only_a_window_from_780_to_880_high_is_the_check_height(self):
        for height, off in ((720, True), (779, True), (780, False), (830, False),
                            (880, False), (881, True), (1080, True)):
            with self.subTest(height=height):
                report = run({"innerHeight": height}, REPORT)["report"]
                warning = f"WARNING: window.innerHeight {height}, not about 830"
                (self.assertIn if off else self.assertNotIn)(warning, report)

    def test_missing_measurements_are_warned(self):
        report = run(REPORT)["report"]
        self.assertIn("WARNING: overflow not measured", report)
        self.assertIn("WARNING: list fill not measured", report)
        self.assertIn("WARNING: spacing not measured", report)
        self.assertIn("spacing <not measured>", report)
        self.assertIn("cut values/headers <not measured>; clipped <not measured>;", report)
        self.assertIn("elements scrolling: <not measured>", report)
        self.assertIn("Style census: <not run>", report)

    def test_a_tab_without_its_own_measurements_is_warned(self):
        measure = [{"dom": {"elements": [scrolling_list("OrdersList")]}, "call": "__vcOverflow('ours')"},
                   {"call": "__vcListFill()"}, {"call": "__vcSpacing()"}]
        out = run(
            *measure,
            {"call": "__vcReport('General')", "as": "first"},
            {"call": "__vcReport('General')", "as": "again"},
            {"call": "__vcReport('Lists')", "as": "stale"},
            *measure,
            {"call": "__vcReport('Lists')", "as": "fresh"},
        )
        self.assertNotIn("WARNING", out["first"])
        self.assertNotIn("WARNING", out["again"])
        self.assertIn("WARNING: overflow is the measurement already reported for General", out["stale"])
        self.assertIn("WARNING: list fill is the measurement already reported for General", out["stale"])
        self.assertIn("WARNING: spacing is the measurement already reported for General", out["stale"])
        self.assertNotIn("WARNING", out["fresh"])

    def test_reporting_an_unmeasured_tab_again_still_rejects_the_old_measurements(self):
        out = run(
            {"dom": {"elements": [scrolling_list("OrdersList")]}, "call": "__vcOverflow('ours')"},
            {"call": "__vcListFill()"}, {"call": "__vcSpacing()"},
            {"call": "__vcReport('Overview')"},
            {"call": "__vcReport('Analytics')", "as": "first"},
            {"call": "__vcReport('Analytics')", "as": "second"},
        )
        for report in (out["first"], out["second"]):
            for what in ("overflow", "list fill", "spacing"):
                self.assertIn(f"WARNING: {what} is the measurement already reported for Overview", report)
            self.assertNotIn("OrdersList", report)
            self.assertIn("spacing <not measured>", report)


def padding(top, right, bottom, left, **more):
    return {"padding-top": top, "padding-right": right, "padding-bottom": bottom, "padding-left": left, **more}


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class SpacingTests(unittest.TestCase):
    def spacing(self, *elements):
        return run({"dom": {"elements": list(elements)}, "call": "__vcSpacing()", "as": "spacing"},
                   {"call": "__vcListFill()"}, REPORT)

    def test_spacing_on_the_scale_and_an_island_on_the_recipe_pass(self):
        out = self.spacing(
            el("crt-grid-container", "GeneralIsland", props=padding(
                "16px", "24px", "16px", "24px", **{"background-color": "rgb(255, 255, 255)",
                                                   "row-gap": "0px", "column-gap": "24px"})),
            el("crt-flex-container", "ButtonsFlex", props={"row-gap": "8px", "column-gap": "8px"}))
        self.assertIn("0 spacing findings", out["spacing"])
        self.assertIn("spacing on the scale, islands on the recipe", out["report"])

    def test_a_gap_off_the_scale_is_named(self):
        out = self.spacing(el("crt-flex-container", "NotesFlex", props={"row-gap": "4px", "column-gap": "20px"}))
        self.assertIn("OFF SCALE | NotesFlex (crt-flex-container) | row-gap 4px, column-gap 20px", out["spacing"])
        self.assertIn("spacing OFF SCALE NotesFlex (crt-flex-container)", out["report"])

    def test_an_island_off_its_recipe_is_named(self):
        out = self.spacing(el("crt-grid-container", "TermsIsland", props=padding(
            "24px", "24px", "24px", "24px", **{"background-color": "rgb(255, 255, 255)"})))
        self.assertIn("OFF RECIPE | TermsIsland (crt-grid-container) | padding 24px 24px 24px 24px, "
                      "recipe 16px 24px 16px 24px", out["spacing"])

    def test_a_stand_recipe_can_be_passed(self):
        island = el("crt-grid-container", "TermsIsland", props=padding(
            "24px", "24px", "24px", "24px", **{"background-color": "rgb(255, 255, 255)"}))
        out = run({"dom": {"elements": [island]}, "call": "__vcSpacing([24, 24, 24, 24])", "as": "spacing"})
        self.assertIn("0 spacing findings", out["spacing"])

    def test_steps_without_a_keyword_written_as_pixels_are_on_the_scale(self):
        out = self.spacing(el("crt-flex-container", "HintFlex", props=padding(
            "12px", "0px", "32px", "0px", **{"row-gap": "12px", "column-gap": "32px"})))
        self.assertIn("0 spacing findings", out["spacing"])

    def test_a_plain_container_may_pad_one_side(self):
        out = self.spacing(el("crt-flex-container", "Row", props=padding("0px", "0px", "8px", "0px")))
        self.assertIn("0 spacing findings", out["spacing"])

    # Measured on 10.3.1338: every panel's host paints the base colour with an 8 px radius, and the panel's
    # padding and colour classes sit on its first inner div, 8 px 16 px when the padding is left at the default.
    HOST = {"background-color": "rgb(255, 255, 255)", "border-radius": "8px"}

    def test_a_collapsible_island_on_the_recipe_passes(self):
        out = self.spacing(el("crt-expansion-panel", "SalesInfoPanel", props=self.HOST, children=[
            el("div", props=padding("16px", "24px", "16px", "24px",
                                    **{"background-color": "rgb(255, 255, 255)", "border-radius": "8px"}))]))
        self.assertIn("0 spacing findings", out["spacing"])

    def test_a_collapsible_island_at_the_panel_default_padding_is_off_its_recipe(self):
        out = self.spacing(el("crt-expansion-panel", "SalesInfoPanel", props=self.HOST, children=[
            el("div", props=padding("8px", "16px", "8px", "16px", **{"background-color": "rgb(255, 255, 255)"}))]))
        self.assertIn("OFF RECIPE | SalesInfoPanel (crt-expansion-panel) | padding 8px 16px 8px 16px, "
                      "recipe 16px 24px 16px 24px", out["spacing"])

    def test_a_panel_without_a_colour_on_the_side_column_is_still_an_island(self):
        # The host's own white shows on the grey side column even when the panel sets no colour.
        out = self.spacing(el("div", props={"background-color": "color(srgb 1 1 1 / 0.9)"}, children=[
            el("crt-expansion-panel", "ApprovalPanel", props=self.HOST, children=[
                el("div", props=padding("8px", "16px", "8px", "16px"))])]))
        self.assertIn("OFF RECIPE | ApprovalPanel (crt-expansion-panel) | padding 8px 16px 8px 16px", out["spacing"])

    def test_a_panel_on_a_white_tab_is_not_an_island(self):
        out = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=self.HOST, children=[
                el("div", props=padding("8px", "16px", "8px", "16px"))])]))
        self.assertIn("0 spacing findings", out["spacing"])

    def test_a_tab_panel_with_a_radius_is_a_panel_border_not_an_island_off_its_recipe(self):
        # A borderRadius keyword on a tab panel adds a 1 px inner border inside the host's own card.
        out = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=self.HOST, children=[
                el("div", props=padding("8px", "16px", "8px", "16px", **{
                    "border-radius": "8px", "border-top-style": "solid", "border-top-width": "1px"}))])]))
        self.assertIn("PANEL BORDER | TermsGroup (crt-expansion-panel) | a border and radius 8px inside the "
                      "host's card", out["spacing"])
        self.assertNotIn("OFF RECIPE", out["spacing"])
        self.assertIn("spacing PANEL BORDER TermsGroup (crt-expansion-panel)", out["report"])

    def test_a_tinted_tab_panel_is_a_panel_border(self):
        out = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=self.HOST, children=[
                el("div", props=padding("8px", "16px", "8px", "16px",
                                        **{"background-color": "rgb(240, 244, 248)"}))])]))
        self.assertIn("PANEL BORDER | TermsGroup (crt-expansion-panel) | background rgb(240, 244, 248) inside the "
                      "host's card", out["spacing"])

    def test_a_tab_panel_coloured_like_its_card_is_not_a_finding(self):
        out = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=self.HOST, children=[
                el("div", props=padding("8px", "16px", "8px", "16px",
                                        **{"background-color": "rgb(255, 255, 255)"}))])]))
        self.assertIn("0 spacing findings", out["spacing"])

    def test_a_transparent_host_compares_the_tint_with_what_the_panel_sits_on(self):
        clear = {"background-color": "rgba(0, 0, 0, 0)"}
        tinted = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=clear, children=[
                el("div", props=padding("8px", "16px", "8px", "16px",
                                        **{"background-color": "rgb(240, 244, 248)"}))])]))
        self.assertIn("PANEL BORDER | TermsGroup (crt-expansion-panel) | background rgb(240, 244, 248)", tinted["spacing"])
        same = self.spacing(el("div", props={"background-color": "rgb(255, 255, 255)"}, children=[
            el("crt-expansion-panel", "TermsGroup", props=clear, children=[
                el("div", props=padding("8px", "16px", "8px", "16px",
                                        **{"background-color": "rgb(255, 255, 255)"}))])]))
        self.assertIn("0 spacing findings", same["spacing"])

    def test_a_side_column_island_keeps_its_radius(self):
        out = self.spacing(el("div", props={"background-color": "color(srgb 1 1 1 / 0.9)"}, children=[
            el("crt-expansion-panel", "ApprovalPanel", props=self.HOST, children=[
                el("div", props=padding("16px", "24px", "16px", "24px", **{"border-radius": "8px"}))])]))
        self.assertIn("0 spacing findings", out["spacing"])

    def test_components_that_are_not_containers_are_left_to_the_platform(self):
        out = self.spacing(el("crt-input", "Name", props=padding("6px", "10px", "6px", "10px")))
        self.assertIn("0 spacing findings", out["spacing"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class IslandFillTests(unittest.TestCase):
    # The share is taken inside the padding, so a compact tile with the island padding must pass.
    CARD = {"background-color": "rgb(255, 255, 255)", "padding-top": "12px", "padding-bottom": "12px",
            "padding-left": "16px", "padding-right": "16px"}

    def tile(self, name, height, *leaves):
        return el("crt-flex-container", name, cw=300, h=height, props=self.CARD, children=list(leaves))

    def fill(self, *elements):
        return run({"dom": {"elements": list(elements)}, "call": "__vcFill()", "as": "fill"},
                   {"call": "__vcReport('Overview')", "as": "report"})

    def test_a_compact_tile_fills_its_island(self):
        out = self.fill(self.tile("OverdueTile", 72,
            el("span", cw=268, h=16, x=16, y=12, text="Overdue invoices"),
            el("span", cw=80, h=28, x=16, y=30, text="3")))
        self.assertIn("1 islands measured, 0 under 50%", out["fill"])
        self.assertIn("island fill every island at least half full", out["report"])

    def test_a_tile_two_rows_high_for_one_line_is_mostly_empty(self):
        out = self.fill(self.tile("OverdueTile", 136,
            el("span", cw=268, h=16, x=16, y=12, text="Overdue invoices"),
            el("span", cw=80, h=28, x=16, y=30, text="3")))
        self.assertIn("MOSTLY EMPTY | OverdueTile (crt-flex-container) | island 300x136 px, content fills 39% "
                      "(rows 44 of 112 px, width 268 of 268 px)", out["fill"])
        self.assertIn("island fill OverdueTile (crt-flex-container) island 300x136 px", out["report"])

    def test_a_short_label_in_a_wide_island_is_mostly_empty(self):
        out = self.fill(self.tile("NotesIsland", 72, el("span", cw=60, h=40, x=16, y=16, text="Notes")))
        self.assertIn("MOSTLY EMPTY | NotesIsland", out["fill"])

    def test_a_container_that_draws_no_surface_is_not_an_island(self):
        out = self.fill(el("crt-flex-container", "Row", cw=300, h=136,
                           children=[el("span", cw=40, h=16, text="x")]))
        self.assertIn("0 islands measured", out["fill"])


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class ButtonHeightTests(unittest.TestCase):
    # Measured on 10.3.1338: the record header's Save, Cancel and lock render 32 px each.
    def buttons(self, *elements):
        return run({"dom": {"elements": list(elements)}, "call": "__vcButtons()", "as": "buttons"})["buttons"]

    def test_a_row_of_buttons_at_one_height_passes(self):
        out = self.buttons(el("div", children=[
            el("crt-button", "SaveButton", h=32), el("crt-button", "CancelButton", h=32),
            el("crt-button", "SetRecordRightsButton", h=32)]))
        self.assertIn("0 button rows of uneven height", out)

    def test_an_added_button_lower_than_its_neighbours_is_named(self):
        out = self.buttons(el("div", children=[
            el("crt-button", "ApproveButton", h=24), el("crt-button", "CloseButton", h=32),
            el("crt-button", "SetRecordRightsButton", h=32)]))
        self.assertIn("UNEVEN BUTTONS | ApproveButton 24px, CloseButton 32px, SetRecordRightsButton 32px", out)

    def test_buttons_in_different_rows_may_differ(self):
        out = self.buttons(
            el("div", children=[el("crt-button", "SaveButton", h=32), el("crt-button", "CloseButton", h=32)]),
            el("div", children=[el("crt-button", "AddButton", h=18), el("crt-button", "RefreshButton", h=18)]))
        self.assertIn("0 button rows of uneven height", out)


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class CensusTests(unittest.TestCase):
    def test_a_border_only_ours_has_is_listed_with_its_component(self):
        out = run(
            {"dom": {"elements": [el("crt-expansion-panel", "ReferencePanel")]},
             "call": "__vcCensus('reference')"},
            {"dom": {"elements": [
                el("crt-expansion-panel", "TermsPanel", props=border("1px", "solid", "rgb(222, 222, 222)")),
                el("crt-expansion-panel", "NotesPanel"),
            ]}, "call": "__vcCensus('ours')", "as": "diff"},
        )
        self.assertIn("ours vs reference: 1 only in ours (+), 0 only in the reference (-)", out["diff"])
        self.assertIn("+ crt-expansion-panel | border: 1px solid rgb(222, 222, 222)   <- TermsPanel", out["diff"])

    def test_transparent_background_and_no_shadow_are_not_styles(self):
        out = run({"dom": {"elements": [el("crt-expansion-panel", "Panel", props={
            "background-color": "rgba(0, 0, 0, 0)", "box-shadow": "none", "border-radius": "0px"})]},
            "call": "__vcCensus('reference')", "as": "census"})
        self.assertIn("reference: 1 named components, 0 styled", out["census"])

    def test_a_style_only_the_reference_has_is_listed(self):
        out = run(
            {"dom": {"elements": [el("crt-expansion-panel", "ReferencePanel", props={"border-radius": "8px"})]},
             "call": "__vcCensus('reference')"},
            {"dom": {"elements": [el("crt-expansion-panel", "TermsPanel")]},
             "call": "__vcCensus('ours')", "as": "diff"},
        )
        self.assertIn("- crt-expansion-panel | radius: 8px", out["diff"])


if __name__ == "__main__":
    unittest.main()

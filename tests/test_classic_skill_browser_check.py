"""Guards on how a classic-to-freedom-migration build task checks its page in the browser.

A browser check is the most expensive evidence a builder collects: every screenshot and
every DOM read stays in its conversation for the rest of the task. So a build task opens
the browser ONCE, after its last save, and reads the cheapest evidence that answers the
question first - the data requests the page sends, then the console, then the DOM - with
a screenshot only where the layout itself is what is checked. Between edits the evidence
is the saved schema read back with `get-page`; a second check only confirms the fix of a
defect the first found, and there is no third. A rule or handler is exercised with one value
change per acceptance criterion and read off the captured request or one DOM read, and every
page-writing task reports its count in a `Browser checks:` Notes line, because the engine
never sees the tool calls. These tests keep that rule in the brief
every builder reads whole, keep the request-hook recipe in the reference the builder looks
up, and keep that reference handed to every task kind that builds or repairs a page.
"""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCES = ROOT / "toolkit/skills/classic-to-freedom-migration/references"
EXECUTION = REFERENCES / "build-task-execution.md"
BUILD_PAGE = REFERENCES / "build-page.md"
BROWSER_CHECK = REFERENCES / "freedom-ui-browser-check.md"
ORCHESTRATE = REFERENCES / "orchestrate-build.md"

CHEAP_HEADING = "## Cheap evidence first"
POINTER = "`./references/freedom-ui-browser-check.md` → *Cheap evidence first*"
# The evidence kinds, cheapest first, each by a phrase its list item must carry.
RANKING = ("SelectQuery", "read_console_messages", "javascript_tool", "screenshot")
# The task kinds that save a page body and so open it in the browser. Section dashboards
# are built inside the list page's build task and open that page too.
PAGE_WRITING_KINDS = ("Page build", "Repair round", "Whole migration", "Section dashboards")
# Wording that allows a re-open after every fix with no count; the two-check cap stands in its place.
UNCAPPED_RECHECK = "only after fixing a defect that check found"
# The paragraph that follows the ranked list in the brief and in the reference.
BEHAVIOUR_ANCHOR = "A rule or handler is behaviour"


def read(path):
    return path.read_text(encoding="utf-8")


def flat(text):
    """Text with line breaks folded, so a phrase wrapped across lines still matches."""
    return re.sub(r"\s+", " ", text)


def section(text, start, end):
    """The text between the first `start` and the next `end` after it (end of text if none).

    Raises when `start` is missing: an empty slice would make every containment check pass.
    """
    begin = text.find(start)
    if begin < 0:
        raise AssertionError(f"anchor {start!r} not found")
    stop = text.find(end, begin + len(start))
    return text[begin:] if stop < 0 else text[begin:stop]


def ranked_items(text):
    """The numbered items of the first `1.`-to-`4.` list in `text`, folded flat."""
    items = re.findall(r"^\s*([1-4])\. (.+?)(?=^\s*[1-9]\. |\n\n|\Z)", text, re.M | re.S)
    numbers = [n for n, _ in items[:4]]
    if numbers != ["1", "2", "3", "4"]:
        raise AssertionError(f"no four-item ranked list found; read items {numbers}")
    return [flat(body) for _, body in items[:4]]


def dispatch_rows():
    """The step-7.3 dispatch table as {task kind: (briefs cell, references cell)}."""
    step = section(read(ORCHESTRATE), "**7.3 What each sub-agent is handed.**", "**7.4 ")
    rows = {}
    for line in step.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if line.lstrip().startswith("|") and len(cells) == 4 and not set(cells[0]) <= set("-: "):
            rows[cells[0]] = (cells[2], cells[3])
    return rows


class ReloadingActionTests(unittest.TestCase):
    """A check that clicks an action which reloads the page compares the record itself."""

    def setUp(self):
        self.text = flat(section(read(BROWSER_CHECK), "## The same record before and after", "\n## "))

    def test_the_record_is_compared_by_id_and_identifying_values(self):
        self.assertIn("note its `Id` and the values that identify it", self.text)
        self.assertIn("read those values from the page again", self.text)

    def test_the_url_is_not_taken_as_proof(self):
        self.assertIn("the URL proves nothing", self.text)

    def test_the_record_opened_is_not_the_first_one(self):
        self.assertIn("NOT the first of its object", self.text)

    def test_the_rule_is_pointed_at_and_the_lint_row_is_named(self):
        self.assertIn("`page-schema-handlers`", self.text)
        self.assertIn("`record-reload-loses-parameters`", self.text)


class OneCheckPerTaskTests(unittest.TestCase):
    def setUp(self):
        self.text = flat(read(EXECUTION))

    def test_the_brief_asks_for_one_check_after_the_last_save(self):
        for phrase in (
            "ONE browser check per task",
            "after your last save",
            "not after each edit",
        ):
            self.assertIn(phrase, self.text)

    def test_between_edits_the_evidence_is_a_schema_read_back(self):
        self.assertRegex(self.text, r"[Bb]etween edits[^.]*`get-page`")

    def test_the_brief_caps_the_checks_at_two(self):
        self.assertIn("At most TWO browser checks per task", self.text)
        self.assertRegex(self.text, r"second[^.]*only to confirm the fix of a defect the first check found")
        self.assertIn("there is no third", self.text)

    def test_any_other_question_between_saves_is_a_read_back(self):
        self.assertRegex(self.text, r"other question between saves[^.]*`get-page`[^.]*never by opening the page")

    def test_the_uncapped_recheck_wording_is_gone(self):
        for path in (EXECUTION, BROWSER_CHECK):
            self.assertNotIn(UNCAPPED_RECHECK, flat(read(path)), path.name)

    def test_the_reference_states_the_same_cap(self):
        cheap = flat(section(read(BROWSER_CHECK), CHEAP_HEADING, "\n## "))
        self.assertIn("at most TWO per task", cheap)
        self.assertIn("confirm the fix of a defect the first check found", cheap)

    def test_the_reference_states_the_norm_and_its_exception_in_one_sentence(self):
        cheap = flat(section(read(BROWSER_CHECK), CHEAP_HEADING, "\n## "))
        self.assertRegex(cheap, r"opens the browser once, after its last save[^.]*a second time only to confirm the fix")
        self.assertNotIn("ONCE", cheap)

    def test_the_per_save_wording_is_gone(self):
        self.assertNotIn("After saving a page, and always before building anything that depends on it", self.text)

    def test_build_page_names_the_per_edit_check_as_a_trap(self):
        traps = section(read(BUILD_PAGE), "## Known Traps", "\n## ")
        bullets = [flat(b) for b in re.findall(r"^- (\*\*.+?)(?=^- |\Z)", traps, re.M | re.S)]
        hits = [b for b in bullets if "after each edit" in b and "browser" in b.lower()]
        self.assertTrue(hits, "no Known Traps bullet names a browser check after each edit")
        self.assertIn("get-page", hits[0])

    def test_build_page_names_the_save_check_fix_loop_as_a_trap(self):
        traps = section(read(BUILD_PAGE), "## Known Traps", "\n## ")
        bullets = [flat(b) for b in re.findall(r"^- (\*\*.+?)(?=^- |\Z)", traps, re.M | re.S)]
        hits = [b for b in bullets if "save-check-fix" in b]
        self.assertTrue(hits, "no Known Traps bullet names the save-check-fix loop")
        self.assertIn("at most two", hits[0])


class BrowserChecksNotesLineTests(unittest.TestCase):
    """The engine never sees a tool call, so the count is visible only if the task writes it."""

    def setUp(self):
        self.text = flat(read(EXECUTION))

    def test_the_brief_requires_the_notes_line(self):
        self.assertIn("`Browser checks: N — <what each check answered>`", self.text)
        self.assertRegex(self.text, r"Browser checks: N[^.]*under `## Notes`|under `## Notes`[^.]*Browser checks: N")

    def test_every_page_writing_task_writes_it_even_with_no_check(self):
        notes = section(read(EXECUTION), "**Report the count.**", "\n\n")
        self.assertIn("Every task that saved a page", flat(notes))
        self.assertIn("Browser checks: 0", flat(notes))

    def test_no_check_is_valid_only_when_declined_or_when_it_could_not_run(self):
        # A get-page read-back reads the saved schema, not the running page, so it never
        # stands in for the post-save check; neither does "no browser surface", since
        # page-smoke needs none.
        notes = flat(section(read(EXECUTION), "**Report the count.**", "\n\n"))
        self.assertRegex(notes, r"N=0 is valid only under `Browser: none`[^.]*could not run")
        self.assertRegex(notes, r"never because the `get-page` read-backs")
        self.assertNotIn("no browser surface was available", notes)
        self.assertNotIn("why the read-backs sufficed", notes)

    def test_a_count_above_the_cap_is_a_defect(self):
        notes = flat(section(read(EXECUTION), "**Report the count.**", "\n\n"))
        self.assertIn("N above 2 is a defect in the task", notes)

    def test_the_line_names_only_readers_that_exist(self):
        # The judge reads a task's Notes by hand, and the result report reads N
        # (engine/report.mjs browserChecksOf); nothing else does.
        notes = flat(section(read(EXECUTION), "**Report the count.**", "\n\n"))
        self.assertIn("a reviewer and the judge", notes)
        self.assertIn("the result report reads N", notes)
        self.assertIn("BUILT, NOT EXERCISED", notes)
        self.assertNotIn("cost counter", notes)


class BehaviourEvidenceTests(unittest.TestCase):
    """A rule or handler is checked by one value change per AC, read off the request or the DOM."""

    def behaviour(self, path, start, end):
        return flat(section(section(read(path), start, end), BEHAVIOUR_ANCHOR, "\n\n"))

    def assert_behaviour_step(self, text, where):
        self.assertIn("get-page", text, f"{where}: the wiring is not checked in get-page first")
        self.assertIn("one value change per AC", text, where)
        self.assertRegex(text, r"e\.g\. `form_input`", where)
        self.assertIn("captured `UpdateQuery`", text, where)
        self.assertIn("one DOM read", text, where)
        self.assertIn("read the record back", text, where)
        self.assertRegex(text, r"AC that says something must NOT happen[^.]*exercised", where)

    def test_the_brief_ranking_has_a_behaviour_step(self):
        text = self.behaviour(EXECUTION, "**Evidence, cheapest first.**", "The hook snippet")
        self.assert_behaviour_step(text, EXECUTION.name)

    def test_the_reference_carries_the_behaviour_recipe(self):
        text = self.behaviour(BROWSER_CHECK, CHEAP_HEADING, "**The request hook.**")
        self.assert_behaviour_step(text, BROWSER_CHECK.name)
        self.assertIn("not a click-and-type sequence", text)


class HandlerProofTests(unittest.TestCase):
    def test_the_handler_paragraph_names_the_proof(self):
        para = flat(section(read(BUILD_PAGE), "**A ported behaviour's Evidence lists every AC", "\n\n"))
        self.assertIn("fires on a UI save in the browser", para)
        self.assertIn("captured `UpdateQuery`", para)
        self.assertIn("read the record back", para)
        self.assertRegex(para, r"detail[^.]*captured `SelectQuery` filter")
        self.assertIn("`build-task-execution.md` → *Evidence, cheapest first*", para)


class EvidenceRankingTests(unittest.TestCase):
    def assert_ranked(self, text, where):
        items = ranked_items(text)
        for rank, (phrase, item) in enumerate(zip(RANKING, items), 1):
            self.assertIn(phrase, item, f"{where}: item {rank} does not carry {phrase!r}")
        self.assertIn("UpdateQuery", items[0], where)
        self.assertIn("before the page loads", items[0], where)
        self.assertIn("find", items[2], where)
        screenshot = items[3]
        for phrase in ("only where the layout", "at most one per page", "creatio-ui-guidelines"):
            self.assertIn(phrase, screenshot, f"{where}: the screenshot item lacks {phrase!r}")

    def test_the_brief_ranks_the_evidence(self):
        self.assert_ranked(section(read(EXECUTION), "**Evidence, cheapest first.**", "\n\n**"), EXECUTION.name)

    def test_the_reference_ranks_the_evidence_the_same_way(self):
        self.assert_ranked(section(read(BROWSER_CHECK), CHEAP_HEADING, "\n## "), BROWSER_CHECK.name)

    def test_tools_are_examples_of_an_evidence_kind(self):
        # Browser surfaces name their tools differently, so the kind leads and the tool
        # is an example of it.
        items = ranked_items(section(read(EXECUTION), "**Evidence, cheapest first.**", "\n\n**"))
        self.assertTrue(all("e.g." in item for item in items[1:3]), items[1:3])


class RequestHookChecksTests(unittest.TestCase):
    def test_the_brief_names_the_checks_the_request_hook_answers(self):
        first = ranked_items(section(read(EXECUTION), "**Evidence, cheapest first.**", "\n\n**"))[0]
        self.assertIn("ForwardReference", first)
        self.assertRegex(first, r"detail[^.]*`SelectQuery`[^.]*filters")

    def test_the_reference_says_how_each_check_reads_off_the_hook(self):
        cheap = flat(section(read(BROWSER_CHECK), CHEAP_HEADING, "\n## "))
        self.assertIn("ForwardReference", cheap)
        self.assertRegex(cheap, r"detail[^.]*filters")


class CheapEvidenceReferenceTests(unittest.TestCase):
    def setUp(self):
        self.cheap = section(read(BROWSER_CHECK), CHEAP_HEADING, "\n## ")

    def snippets(self):
        return re.findall(r"```js\n(.*?)```", self.cheap, re.S)

    def test_the_section_carries_a_request_hook_snippet(self):
        hooks = [s for s in self.snippets() if "XMLHttpRequest" in s and "fetch" in s]
        self.assertTrue(hooks, "no snippet hooks both XMLHttpRequest and fetch")
        for name in ("SelectQuery", "UpdateQuery"):
            self.assertIn(name, hooks[0])

    def test_the_read_out_unpacks_a_batch_into_its_items_and_their_own_results(self):
        readouts = [s for s in self.snippets() if "rootSchemaName" in s]
        self.assertTrue(readouts, "no read-out snippet narrows by rootSchemaName")
        self.assertIn("q.body.items", readouts[0])
        self.assertIn("queryResults", readouts[0])

    def test_the_hook_keeps_each_response_whole(self):
        hooks = [s for s in self.snippets() if "XMLHttpRequest" in s]
        self.assertTrue(hooks, "no request hook snippet")
        keep = hooks[0][hooks[0].index("const keep"):hooks[0].index("const open")]
        self.assertNotIn(".slice(", keep)

    @unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
    def test_every_snippet_parses(self):
        snippets = self.snippets()
        self.assertGreaterEqual(len(snippets), 2, "expected the hook and its read-out snippet")
        for snippet in snippets:
            result = subprocess.run(
                ["node", "-e", "new Function(require('fs').readFileSync(0, 'utf8'))"],
                input=snippet, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(result.returncode, 0, f"snippet does not parse:\n{snippet}\n{result.stderr}")

    def test_the_brief_points_at_the_section_by_heading(self):
        self.assertIn(POINTER, flat(read(EXECUTION)))

    def test_page_writing_tasks_are_handed_the_reference_to_look_up(self):
        rows = dispatch_rows()
        for kind in PAGE_WRITING_KINDS:
            matches = [cells for name, cells in rows.items() if name.startswith(kind)]
            self.assertEqual(len(matches), 1, f"expected one 7.3 row for {kind!r}, found {len(matches)}")
            briefs, references = matches[0]
            self.assertIn("`./references/freedom-ui-browser-check.md`", references, kind)
            self.assertNotIn("freedom-ui-browser-check.md", briefs, f"{kind}: handed as a brief")

    def test_no_row_hands_the_reference_as_a_brief(self):
        briefs = [name for name, (cell, _) in dispatch_rows().items() if "freedom-ui-browser-check.md" in cell]
        self.assertFalse(briefs, f"handed as a brief to read whole: {briefs}")


# A page as the platform nests it: grids whose cells are plain wrappers, blocks behind a shadow root. A node is
# [tag, element name or None, top, bottom, children]; a tag ending in `#` keeps its children in a shadow root.
LAYOUT_PROBE = r"""
const [script, page] = JSON.parse(require('fs').readFileSync(0, 'utf8'));
function el([tag, name, top, bottom, kids]) {
  const inner = (kids || []).map(el);
  const shadow = tag.endsWith('#');
  return { tagName: tag.replace('#', '').toUpperCase(), children: shadow ? [] : inner,
    shadowRoot: shadow ? { children: inner } : null, textContent: '',
    getAttribute: (a) => (a === 'element-name' ? name : null),
    getBoundingClientRect: () => ({ top, bottom, height: bottom - top }) };
}
const document = { documentElement: el(page) };
process.stdout.write(eval(script));
"""


def layout_block(name, top, bottom, content_bottom):
    """A cell from `top` to `bottom` holding a named block whose last field ends at `content_bottom`."""
    field = ["input", None, top + 24, content_bottom, []]
    return ["div", None, top, bottom, [["crt-grid#", name, top, bottom, [field]]]]


@unittest.skipIf(shutil.which("node") is None, "node is not on PATH")
class BlockHeightScriptTests(unittest.TestCase):
    """The script names a block higher than its fields, and only such a block."""

    def setUp(self):
        self.text = section(read(BROWSER_CHECK), "## Measure the block heights", "\n## ")
        self.script = re.search(r"```js\n(.*?)```", self.text, re.S).group(1)

    def answer(self, *cells):
        page = ["html", None, 0, 900, [["crt-flex", None, 0, 900, [["crt-grid", "CardContentWrapper", 0, 830, list(cells)]]]]]
        result = subprocess.run(["node", "-e", LAYOUT_PROBE], input=json.dumps([self.script, page]),
                                capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def test_blocks_stretched_to_equal_rows_are_named_with_their_empty_height(self):
        answer = self.answer(layout_block("Top", 0, 271, 108), layout_block("Header", 279, 550, 387),
                             layout_block("Tabs", 558, 830, 830))
        self.assertEqual(answer, "STRETCHED: Top 271px, 163px of it empty; Header 271px, 163px of it empty")

    def test_blocks_as_high_as_their_fields_are_not_named(self):
        answer = self.answer(layout_block("Top", 0, 132, 108), layout_block("Header", 140, 272, 248),
                             layout_block("Tabs", 280, 540, 540))
        self.assertEqual(answer, "2 blocks, none stretched")

    def test_the_last_block_may_take_the_rest_of_the_window(self):
        answer = self.answer(layout_block("Top", 0, 132, 108), layout_block("Tabs", 140, 830, 300))
        self.assertEqual(answer, "1 blocks, none stretched")

    def test_a_block_as_high_as_a_taller_neighbour_is_not_stretched(self):
        answer = self.answer(layout_block("Short", 0, 300, 80), layout_block("Tall", 0, 300, 276),
                             layout_block("Tabs", 308, 830, 830))
        self.assertEqual(answer, "2 blocks, none stretched")

    def test_a_page_with_no_block_above_another_is_not_a_pass(self):
        self.assertIn("nothing measured", self.answer(layout_block("Only", 0, 830, 108)))
        self.assertIn("`nothing measured`** is not a pass", self.text)

    def test_a_run_that_cannot_measure_says_the_layout_was_not_checked(self):
        for text in (flat(self.text), flat(read(EXECUTION))):
            self.assertIn("`Layout check: not checked — ", text)
            self.assertIn("`Layout check: measured — ", text)
        self.assertIn("`page-smoke` reports fields and buttons, not sizes", flat(self.text))

    def test_the_brief_points_at_the_section(self):
        self.assertIn("`freedom-ui-browser-check.md` → *Measure the block heights*", flat(read(EXECUTION)))


class BrowserQuestionTests(unittest.TestCase):
    """Step 7.0b asks the browser question once; the engine reads only the line it records."""

    def setUp(self):
        self.text = flat(section(read(ORCHESTRATE), "**7.0b The browser question", "**One answer about one check"))

    def test_the_warning_says_how_a_machine_wide_no_is_reversed(self):
        self.assertIn("passes `browser=existing` or `browser=download` replaces it", self.text)
        self.assertIn("deleting `page-smoke-browser` from clio's settings", self.text)

    def test_the_line_carries_its_evidence(self):
        self.assertIn("`Browser: page-smoke (user: \"<their words>\"; page-smoke: success)`", self.text)
        self.assertIn("`Browser: surface (user: \"<their words>\"; surface: <what answered>)`", self.text)

    def test_surface_is_established_before_it_is_recorded(self):
        self.assertIn("Establish the surface first", self.text)
        self.assertIn("never record `surface` on the wish alone", self.text)

    def test_a_folder_mid_build_is_not_held(self):
        self.assertIn("A folder whose page work has already begun", self.text)

    def test_a_stored_no_is_announced_and_can_be_reversed(self):
        self.assertIn("A first reply with `code: browser-declined`", self.text)
        self.assertIn("never carry it into this run unannounced", self.text)
        self.assertIn("call `page-smoke` with `browser=existing` and no `browser-path`", self.text)
        self.assertIn("`code: browser-not-found`", self.text)


class ListRowsAfterActionTests(unittest.TestCase):
    """A check that clicks an action which changes rows of a list compares the rows themselves."""

    def setUp(self):
        self.text = flat(section(read(BROWSER_CHECK), "## The same list rows before and after", "\n## "))

    def test_the_rows_are_counted_and_named_before_and_after(self):
        self.assertIn("note how many rows the list shows and which ones", self.text)
        self.assertIn("read the rows from the page again", self.text)

    def test_the_action_runs_on_one_row_and_on_all_rows(self):
        self.assertIn("more than one row", self.text)
        self.assertRegex(self.text, r"with ONE row selected[^.]*with ALL rows selected")

    def test_the_saved_data_is_not_taken_as_proof(self):
        self.assertIn("the database proves nothing about the list", self.text)

    def test_a_row_the_action_filters_out_is_not_a_defect(self):
        self.assertRegex(self.text, r"stops matching the list's own filter[^.]*is not a defect")

    def test_the_rule_is_pointed_at_and_not_restated(self):
        self.assertIn("`page-schema-code-architecture`", self.text)
        self.assertNotIn("useLastLoadParameters", self.text)


class LastSaveRuleTests(unittest.TestCase):
    """A page counts as exercised on a check made after its LAST SAVE, as the result report decides it."""

    def test_the_builder_brief_states_the_last_save_rule(self):
        notes = flat(section(read(EXECUTION), "**Report the count.**", "\n\n"))
        self.assertIn("only when a check was made after its LAST SAVE", notes)
        self.assertIn("every task that saves a page owes its own check after its own last save", notes)
        self.assertIn("writes `Page saved: no` under `## Notes`", notes)
        self.assertIn("A page with no check after its last save ends the run as **BUILT, NOT EXERCISED**", notes)
        self.assertNotIn("whose last built task reports no check", notes)
        self.assertNotIn("none of whose tasks", notes)

    def test_the_orchestrator_report_step_states_the_same_rule(self):
        text = flat(read(ORCHESTRATE))
        self.assertIn("a page with no `Browser checks: ≥1` after its LAST SAVE", text)
        self.assertIn("a task that writes `Page saved: no` saved nothing", text)
        self.assertNotIn("none of whose build tasks", text)


if __name__ == "__main__":
    unittest.main()

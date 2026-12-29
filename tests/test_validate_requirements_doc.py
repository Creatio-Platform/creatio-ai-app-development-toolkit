import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TESTS = Path(__file__).resolve().parent
if str(TESTS) not in sys.path:
    sys.path.insert(0, str(TESTS))

from plan_validator_node import NODE, VALIDATOR, WorkflowError, run_cli, validate_requirements_doc  # noqa: E402


VALID_DOC = """# TestApp - Requirements

## 1. Business Outcome

Provide a shared task registry.

- Core problem: tasks are scattered.
- Success signal: team tracks work in one place.
- Assumptions: MVP uses a single workflow.

## 2. Roles and Permissions

- Team member: creates and updates tasks
- roles to create: none
- users to create: none

## 3. Object Model

### 3.1 Section object: Task

**Title:** Task
**Code:** `UsrTask`
**Primary display field:** `Name`
**Description:** Central work item.

| Title | Code | Description | Data type | Required | Default |
| --- | --- | --- | --- | --- | --- |
| Name | `Name` | Task title | Short text | Yes | - |
| Status | `UsrStatusId` | Lifecycle state | Lookup | Yes | New |

Minimum to create:
- Name
- Status

### 3.2 Lookups

- Title: Status; Code: `UsrTaskStatus`; Allowed values: New, Active, Done

## 4. Lifecycle and Statuses

Tasks move through New, Active, and Done.

## 5. Business Logic

- Name and Status are required to create a task.

## 6. UX Expectations

- list columns: Name, Status
- list filters: Status
- form groups: Main information

## 7. Analytics

### 7.1 Section analytics

#### Tasks section dashboards

- dashboard: Task overview
  - access rights: All Employees
  - scope: open tasks by status
  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)

### 7.2 Workplace analytics

- home page: Team overview
  - kind: State of affairs — the lead checks that nothing is wrong and leaves
  - scope: how the whole team is performing right now
  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity

## 8. Edge Cases and Exceptions

- Done tasks are excluded from active views.
"""


class TestValidateRequirementsDocSections(unittest.TestCase):
    def test_valid_doc_passes(self):
        validate_requirements_doc(VALID_DOC)  # must not raise

    def test_missing_section_2_roles_and_permissions(self):
        doc = VALID_DOC.replace("## 2. Roles and Permissions", "## 2. Team Roles")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 2. Roles and Permissions", str(ctx.exception))

    def test_missing_section_1_business_outcome(self):
        doc = VALID_DOC.replace("## 1. Business Outcome", "## 1. Overview")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 1. Business Outcome", str(ctx.exception))

    def test_missing_section_3_object_model(self):
        doc = VALID_DOC.replace("## 3. Object Model", "## 3. Data Model")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 3. Object Model", str(ctx.exception))

    def test_missing_section_4_lifecycle(self):
        doc = VALID_DOC.replace("## 4. Lifecycle and Statuses", "## 4. State Machine")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 4. Lifecycle and Statuses", str(ctx.exception))

    def test_missing_section_5_business_logic(self):
        doc = VALID_DOC.replace("## 5. Business Logic", "## 5. Rules")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 5. Business Logic", str(ctx.exception))

    def test_missing_section_6_ux(self):
        doc = VALID_DOC.replace("## 6. UX Expectations", "## 6. User Interface")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 6. UX Expectations", str(ctx.exception))

    def test_missing_section_7_analytics(self):
        doc = VALID_DOC.replace("## 7. Analytics", "## 7. Reporting")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 7. Analytics", str(ctx.exception))

    def test_missing_section_8_edge_cases(self):
        doc = VALID_DOC.replace("## 8. Edge Cases and Exceptions", "## 8. Notes")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 8. Edge Cases and Exceptions", str(ctx.exception))


class TestValidateRequirementsDocAnalytics(unittest.TestCase):
    def test_missing_section_analytics_subsection(self):
        doc = VALID_DOC.replace("### 7.1 Section analytics", "### 7.1 Reports")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.1 Section analytics", str(ctx.exception))

    def test_missing_workplace_analytics_subsection(self):
        doc = VALID_DOC.replace("### 7.2 Workplace analytics", "### 7.2 Company reports")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.2 Workplace analytics", str(ctx.exception))

    def test_missing_dashboard_label_is_rejected(self):
        # An analytics section with the subheadings but no concrete `dashboard:`
        # block is a placeholder — it must fail the "must be populated" rule.
        doc = VALID_DOC.replace("- dashboard: Task overview", "- Task overview").replace(
            "- dashboard: Team workload", "- Team workload"
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("dashboard:", str(ctx.exception))

    def test_missing_widgets_label_is_rejected(self):
        doc = VALID_DOC.replace(
            "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)", ""
        ).replace("  - widgets: metric — total tasks; list — tasks due this week", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("widgets:", str(ctx.exception))

    def test_flat_section_analytics_without_section_grouping_is_rejected(self):
        # 7.1 must group dashboards by section under a `#### <Section> section
        # dashboards` heading; a flat list (grouping heading removed) must fail.
        doc = VALID_DOC.replace("#### Tasks section dashboards\n\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("section dashboards", str(ctx.exception))

    def test_grouping_heading_only_under_72_does_not_satisfy_71(self):
        # The 7.1 grouping check must be scoped to the 7.1 slice: a flat 7.1 must
        # NOT pass just because a `... section dashboards` heading exists under 7.2.
        doc = VALID_DOC.replace("#### Tasks section dashboards\n\n", "")  # 7.1 now flat
        doc = doc.replace(
            "### 7.2 Workplace analytics\n",
            "### 7.2 Workplace analytics\n\n#### Company section dashboards\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.1", str(ctx.exception))

    def test_workplace_home_page_missing_widgets_is_rejected(self):
        # The §7.2 home page must list its own widgets (it is the app's single home
        # page — populated with metrics/charts, not left as a bare title).
        doc = VALID_DOC.replace(
            "  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity\n",
            "",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("widgets", str(ctx.exception).lower())

    def test_home_page_kind_replaces_a_widget_count(self):
        # A home page shows the blocks its kind needs, so a short list of widgets is valid.
        few = re.sub(r"  - widgets: metric — total tasks;.*", "  - widgets: metric — completed this month; list — overdue tasks", VALID_DOC)
        self.assertNotEqual(VALID_DOC, few)
        validate_requirements_doc(few)
        for kind in ("Decision center", "My day", "State of affairs", "Flow", "Start page", "flow"):
            with self.subTest(kind=kind):
                validate_requirements_doc(few.replace("kind: State of affairs", f"kind: {kind}"))

    def test_home_page_without_one_of_the_five_kinds_is_rejected(self):
        line = "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
        for replacement in ("", "  - kind:\n", "  - kind: Worklist\n", "  - kind: Flowchart\n"):
            with self.subTest(replacement=replacement):
                doc = VALID_DOC.replace(line, replacement)
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("'kind:'", str(ctx.exception))

    def test_widgets_missing_on_leading_dashboard_is_rejected(self):
        # Symmetric to the above but strips the 7.1 (leading) dashboard's widgets,
        # exercising the non-terminal block boundary (end == next dashboard start).
        doc = VALID_DOC.replace(
            "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)", ""
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("widgets:", str(ctx.exception))

    def test_empty_section_analytics_71_is_rejected(self):
        # 7.1 must carry at least one dashboard, not just a grouping heading. Drop
        # the only 7.1 dashboard block (keep its heading); the 7.2 dashboard remains.
        doc = VALID_DOC.replace(
            "- dashboard: Task overview\n"
            "  - access rights: All Employees\n"
            "  - scope: open tasks by status\n"
            "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)\n",
            "",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.1", str(ctx.exception))

    def test_access_rights_missing_on_a_dashboard_is_rejected(self):
        # Every dashboard must state its access rights in the plan (surfaced to the
        # developer). Drop the 7.1 dashboard's access-rights line; 7.2 keeps its own.
        doc = VALID_DOC.replace("  - access rights: All Employees\n  - scope: open tasks by status\n", "  - scope: open tasks by status\n")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("access rights:", str(ctx.exception))

    def test_empty_access_rights_value_is_rejected(self):
        # Presence of the label is not enough: the value after `access rights:` must
        # be non-empty (an agent leaving it blank must not pass).
        doc = VALID_DOC.replace(
            "- dashboard: Task overview\n  - access rights: All Employees\n",
            "- dashboard: Task overview\n  - access rights:\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("access rights:", str(ctx.exception))

    def test_non_all_employees_access_rights_is_rejected(self):
        # Access is a STATIC default: the validator pins the exact value
        # `All Employees`. A narrower/other grant (e.g. a role name) must fail, so an
        # agent cannot silently invent a different access scope.
        doc = VALID_DOC.replace(
            "- dashboard: Task overview\n  - access rights: All Employees\n",
            "- dashboard: Task overview\n  - access rights: Managers\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("All Employees", str(ctx.exception))

    def test_empty_widgets_value_is_rejected(self):
        # Same non-empty-value rule for widgets: a bare `widgets:` must fail.
        doc = VALID_DOC.replace(
            "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)\n",
            "  - widgets:\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("widgets:", str(ctx.exception))

    def test_too_few_widgets_on_71_dashboard_is_rejected(self):
        # Every §7.1 dashboard must carry at least 5 widgets; a 4-widget board fails.
        doc = VALID_DOC.replace(
            "metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)",
            "metric — open tasks count; metric — tasks due this week; chart — tasks by status (bar); list — recent tasks",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("at least 5 widgets", str(ctx.exception))

    def test_too_few_widgets_on_a_later_71_dashboard_is_rejected(self):
        # The min-widgets rule is per dashboard, not just the first one: keep the
        # first §7.1 dashboard valid (5 widgets) and add a SECOND dashboard (its own
        # section group) with only 4 widgets — it must still be rejected.
        second_group = (
            "\n#### Contacts section dashboards\n\n"
            "- dashboard: Contact directory\n"
            "  - access rights: All Employees\n"
            "  - scope: shows who owns which contacts\n"
            "  - widgets: metric — total contacts; metric — new this month; chart — by owner (bar); list — recent contacts\n"  # 4 widgets
        )
        anchor = "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)\n"
        assert anchor in VALID_DOC, "fixture 7.1 dashboard drifted"
        doc = VALID_DOC.replace(anchor, anchor + second_group)
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("at least 5 widgets", str(ctx.exception))

    def test_missing_scope_on_71_dashboard_is_rejected(self):
        # `scope:` is a mandatory §7.1 dashboard field (never empty/TBD), enforced
        # like `widgets:`. Dropping it must fail.
        doc = VALID_DOC.replace("  - scope: open tasks by status\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("scope:", str(ctx.exception))

    def test_empty_scope_value_on_71_dashboard_is_rejected(self):
        # Presence of the label is not enough — the value after `scope:` must be
        # non-empty.
        doc = VALID_DOC.replace(
            "  - scope: open tasks by status\n", "  - scope:\n"
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("scope:", str(ctx.exception))

    def test_missing_scope_on_72_home_page_is_rejected(self):
        # The §7.2 home page must also state its `scope:`.
        doc = VALID_DOC.replace(
            "  - scope: how the whole team is performing right now\n", ""
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("scope:", str(ctx.exception))

    def test_order_of_71_and_72_does_not_matter_when_both_populated(self):
        # The requirement is "both subsections present AND both populated" — the
        # order between 7.1 and 7.2 is irrelevant. A doc that lists 7.2 before 7.1,
        # with both populated, must still PASS (not be rejected on layout).
        sec71 = (
            "### 7.1 Section analytics\n\n"
            "#### Tasks section dashboards\n\n"
            "- dashboard: Task overview\n"
            "  - access rights: All Employees\n"
            "  - scope: open tasks by status\n"
            "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)\n\n"
        )
        sec72 = (
            "### 7.2 Workplace analytics\n\n"
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n"
            "  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity\n\n"
        )
        assert sec71 in VALID_DOC, "fixture block 7.1 drifted"
        assert sec72 in VALID_DOC, "fixture block 7.2 drifted"
        doc = VALID_DOC.replace(sec71 + sec72, sec72 + sec71)  # 7.2 now precedes 7.1
        validate_requirements_doc(doc)  # must not raise

    def test_empty_workplace_analytics_72_is_rejected(self):
        # 7.2 must not be empty: drop its home-page block, leaving 7.1 intact.
        doc = VALID_DOC.replace(
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n"
            "  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity\n",
            "",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.2", str(ctx.exception))

    def test_workplace_analytics_with_dashboard_is_rejected(self):
        # 7.2 is the app's single home page, NOT dashboards. A `dashboard:` block
        # under 7.2 (the mistake this guard exists for) must be rejected.
        doc = VALID_DOC.replace(
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n",
            "- dashboard: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - access rights: All Employees\n"
            "  - scope: how the whole team is performing right now\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("7.2", str(ctx.exception))

    def test_workplace_home_page_with_access_rights_is_rejected(self):
        # A home page has no per-page access rights (its audience is the workplace);
        # an `access rights:` line under 7.2 must be rejected.
        doc = VALID_DOC.replace(
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n",
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - access rights: All Employees\n"
            "  - scope: how the whole team is performing right now\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("access rights", str(ctx.exception).lower())

    def test_two_home_pages_in_72_is_rejected(self):
        # 7.2 is a single page — more than one `home page:` block must be rejected.
        doc = VALID_DOC.replace(
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n"
            "  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity\n",
            "- home page: Team overview\n"
            "  - kind: State of affairs — the lead checks that nothing is wrong and leaves\n"
            "  - scope: how the whole team is performing right now\n"
            "  - widgets: metric — total tasks; metric — open tasks; metric — overdue tasks; metric — completed this month; metric — tasks due this week; chart — tasks by status (donut); chart — tasks by assignee (bar); chart — tasks created per week (column); chart — tasks by priority (bar); list — recent activity\n\n"
            "- home page: Second page\n"
            "  - scope: extra\n"
            "  - widgets: metric — total tasks\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("home page", str(ctx.exception).lower())

    def test_two_section_grouping_headings_in_71_pass(self):
        # A real multi-section app has more than one `#### <Section> section
        # dashboards` heading under §7.1, each with its own dashboards. The validator
        # must accept several grouping headings and check every dashboard's own
        # access-rights/widgets lines across all groups.
        second_group = (
            "\n#### Contacts section dashboards\n\n"
            "- dashboard: Contact directory\n"
            "  - access rights: All Employees\n"
            "  - scope: contacts by owner\n"
            "  - widgets: metric — total contacts; metric — new contacts this month; metric — active contacts; chart — contacts by owner (bar); chart — contacts by type (donut)\n"
        )
        anchor = "  - widgets: metric — open tasks count; metric — tasks due this week; metric — overdue tasks; chart — tasks by status (bar); chart — tasks by assignee (bar)\n"
        assert anchor in VALID_DOC, "fixture 7.1 dashboard drifted"
        doc = VALID_DOC.replace(anchor, anchor + second_group)
        validate_requirements_doc(doc)  # must not raise (two grouping headings in 7.1)

    def test_dashboard_before_first_grouping_heading_is_rejected(self):
        # A dashboard that floats before the first `#### <Section> section dashboards`
        # heading is not grouped — the grouping check must catch it (a lone heading
        # elsewhere in §7.1 must not rescue a flat/floating dashboard).
        floating = (
            "- dashboard: Floating overview\n"
            "  - access rights: All Employees\n"
            "  - scope: everything\n"
            "  - widgets: metric — everything\n\n"
        )
        anchor = "#### Tasks section dashboards\n"
        assert anchor in VALID_DOC, "fixture 7.1 heading drifted"
        doc = VALID_DOC.replace(anchor, floating + anchor)  # dashboard before the heading
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("before the first grouping heading", str(ctx.exception))

    def test_empty_grouping_heading_is_rejected(self):
        # A `#### <Section> section dashboards` heading with no dashboard under it
        # (dashboards from several sections lumped under a single earlier heading,
        # leaving later headings empty) must be rejected.
        doc = VALID_DOC.replace(
            "### 7.2 Workplace analytics",
            "#### Contacts section dashboards\n\n### 7.2 Workplace analytics",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("at least one 'dashboard:' under it", str(ctx.exception))


class TestValidateRequirementsDocTables(unittest.TestCase):
    def test_missing_field_table_in_entity_block(self):
        doc = VALID_DOC.replace(
            "| Title | Code | Description | Data type | Required | Default |\n"
            "| --- | --- | --- | --- | --- | --- |\n"
            "| Name | `Name` | Task title | Short text | Yes | - |\n"
            "| Status | `UsrStatusId` | Lifecycle state | Lookup | Yes | New |\n",
            ""
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("field table", str(ctx.exception).lower())

    def test_table_header_below_first_line_of_block_is_accepted(self):
        # Guards TABLE_HEADER_RE's re.MULTILINE: the field table sits several lines
        # below the object heading (never the block's first line). Push it even
        # further down with extra prose; it must still be found and accepted.
        doc = VALID_DOC.replace(
            "**Description:** Central work item.\n",
            "**Description:** Central work item.\nExtra context line one.\nExtra context line two.\n",
        )
        validate_requirements_doc(doc)  # must not raise (header found on a non-first line)


class TestValidateRequirementsDocMarkers(unittest.TestCase):
    def test_missing_minimum_to_create_marker(self):
        doc = VALID_DOC.replace("Minimum to create:", "Required fields:")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Minimum to create:", str(ctx.exception))

    def test_missing_list_columns_marker(self):
        doc = VALID_DOC.replace("- list columns:", "- columns:")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("list columns:", str(ctx.exception))

    def test_retired_default_list_columns_label_is_rejected(self):
        # The retired `default list columns:` label ends with `list columns:`, so a
        # plain substring check would let an un-migrated doc pass silently.
        doc = VALID_DOC.replace("- list columns: Name, Status", "- default list columns: Name, Status")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("default list", str(ctx.exception).lower())

    def test_retired_default_list_filters_label_is_rejected(self):
        doc = VALID_DOC.replace("- list filters: Status", "- default list filters: Status")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("default list", str(ctx.exception).lower())

    def test_list_filters_carrier_resolves(self):
        # filters branch of UX_CARRIER_RE: a filter title present in the object
        # model must resolve to a carrier and pass.
        doc = VALID_DOC.replace("- list filters: Status", "- list filters: Status, Name")
        validate_requirements_doc(doc)  # must not raise

    def test_list_filters_title_without_carrier_is_rejected(self):
        # Complementary negative for the filters branch: a filter title with no
        # carrier in section 3 must be rejected (guards against the branch silently
        # never running).
        doc = VALID_DOC.replace("- list filters: Status", "- list filters: Nonexistent")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Nonexistent", str(ctx.exception))


class TestValidateRequirementsDocObjectMetadata(unittest.TestCase):
    def test_object_block_starting_with_blank_line_names_heading_in_error(self):
        # OBJECT_HEADING_RE's leading `^\s*` can begin a block on the blank line
        # before the heading, so a block's first line may be blank. The error must
        # name the first NON-BLANK line (the heading), not ''. Force extra blank
        # lines before §3.1 and drop a required marker.
        doc = VALID_DOC.replace("## 3. Object Model\n", "## 3. Object Model\n\n\n")
        doc = doc.replace("**Primary display field:** `Name`\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        msg = str(ctx.exception)
        self.assertIn("Primary display field:", msg)
        self.assertIn("Section object: Task", msg)  # heading named, not ''

    def test_missing_title_line_in_entity(self):
        doc = VALID_DOC.replace("**Title:** Task\n", "").replace("- Title: Status;", "- Status;")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Title:", str(ctx.exception))

    def test_missing_description_marker(self):
        doc = VALID_DOC.replace("**Description:** Central work item.\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Description:", str(ctx.exception))

    def test_missing_title_heading(self):
        doc = VALID_DOC.replace("# TestApp - Requirements", "# TestApp Notes")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("title must match", str(ctx.exception))

    def test_missing_code_marker(self):
        # `Code:` appears in both the object block and the lookup row, and the
        # object block extends through the Lookups subsection, so drop both.
        doc = VALID_DOC.replace("**Code:** `UsrTask`\n", "").replace("Code: `UsrTaskStatus`", "`UsrTaskStatus`")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Code:", str(ctx.exception))

    def test_missing_primary_display_field_marker(self):
        doc = VALID_DOC.replace("**Primary display field:** `Name`\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Primary display field:", str(ctx.exception))

    def test_object_role_and_purpose_are_optional(self):
        # `Object role:` / `Purpose:` were dropped from the required metadata
        # markers; VALID_DOC carries neither, and their absence must not fail.
        self.assertNotIn("Object role:", VALID_DOC)
        self.assertNotIn("Purpose:", VALID_DOC)
        validate_requirements_doc(VALID_DOC)  # must not raise


class TestValidateRequirementsDocRelatedListInline(unittest.TestCase):
    @staticmethod
    def _doc_with_related_list(*extra_lines):
        anchor = "- form groups: Main information\n"
        assert anchor in VALID_DOC, "fixture anchor missing from VALID_DOC"
        block = "\n\n- Related list Subtasks\n  - list columns: Name, Status\n" + "".join(
            f"  {line}\n" for line in extra_lines
        )
        return VALID_DOC.replace(anchor, anchor + block)

    def test_inline_related_list_rejects_each_page_or_form_label(self):
        for label in (
            "form fields: Name, Status",
            "form groups: Main",
            "add page: mini page (Name)",
            "edit page: full record page",
        ):
            with self.subTest(label=label):
                doc = self._doc_with_related_list("add/edit: inline in the list", label)
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("inline related list", str(ctx.exception))

    def test_digit_named_related_list_surface_is_not_a_false_conflict(self):
        # A surface NAME may start with a digit (e.g. "360 Reviews"). It must be
        # detected as its own surface so an adjacent inline list does not absorb
        # its page/form labels and raise a false conflict.
        doc = VALID_DOC.replace(
            "- form groups: Main information\n",
            "- form groups: Main information\n\n"
            "- Related list Subtasks\n  - list columns: Name, Status\n  - add/edit: inline in the list\n\n"
            "- Related list 360 Reviews\n  - list columns: Name, Status\n"
            "  - add page: mini page (Name)\n  - edit page: full record page\n  - form fields: Name, Status\n",
        )
        validate_requirements_doc(doc)  # must not raise (two distinct surfaces)

    def test_inline_related_list_without_page_labels_passes(self):
        doc = self._doc_with_related_list("add/edit: inline in the list")
        validate_requirements_doc(doc)  # must not raise

    def test_default_mini_page_related_list_passes(self):
        doc = self._doc_with_related_list(
            "add page: mini page (Name, Status)",
            "edit page: full record page",
            "form fields: Name, Status",
        )
        validate_requirements_doc(doc)  # must not raise

    def test_inline_related_list_then_section_with_form_labels_passes(self):
        # Guard: a trailing Section's page/form labels must NOT fold into
        # the preceding inline related list's block.
        doc = VALID_DOC.replace(
            "- form groups: Main information\n",
            "- form groups: Main information\n\n"
            "- Related list Subtasks\n  - list columns: Name, Status\n  - add/edit: inline in the list\n\n"
            "- Section Reports\n  - list columns: Name\n  - form groups: Overview\n",
        )
        validate_requirements_doc(doc)  # must not raise

    def test_backticked_bold_related_list_heading_is_detected(self):
        # The §6 contract renders a surface as `- **`Related list <name>`**`. The
        # heading regex must match that form, otherwise the inline conflict check
        # silently becomes a no-op on contract-conforming plans.
        doc = VALID_DOC.replace(
            "- form groups: Main information\n",
            "- form groups: Main information\n\n"
            "- **`Related list Subtasks`**\n  - list columns: Name, Status\n"
            "  - add/edit: inline in the list\n  - form groups: Main\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("inline related list", str(ctx.exception))

    def test_cyrillic_named_related_list_surface_is_detected(self):
        # The code comment at the surface regex claims non-Latin (Cyrillic) names
        # are supported; pin it — a Cyrillic-named surface must still be detected
        # so its own inline/page-label conflict fires.
        doc = VALID_DOC.replace(
            "- form groups: Main information\n",
            "- form groups: Main information\n\n"
            "- Related list Підрядники\n  - list columns: Name, Status\n"
            "  - add/edit: inline in the list\n  - add page: mini page (Name)\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("inline related list", str(ctx.exception))

    def test_inline_related_list_then_bare_section_object_bullets_pass(self):
        # A heading-less surface (the section object, or the "single full page"
        # option) is described with bare top-level `form groups:` bullets. Those
        # must NOT be absorbed into a preceding inline related list's block, which
        # would raise a false conflict.
        doc = VALID_DOC.replace(
            "- form groups: Main information\n",
            "- Related list Subtasks\n  - list columns: Name, Status\n"
            "  - add/edit: inline in the list\n"
            "- form groups: Main information\n",
        )
        validate_requirements_doc(doc)  # must not raise


PORTAL_BLOCK = (
    "## 8. Portal section\n\n"
    "- portal sections: 1 (Tasks)\n"
    "- external workplace: new Portal workplace Task portal\n"
    "- **`Section Tasks`** — external self-service view.\n"
    "  - list columns: Name, Status\n"
    "  - form fields: Name\n"
    "  - add page: mini page (Name)\n"
    "  - edit page: full record page\n"
    "  - external access: read, create\n"
    "  - external record scope: own contact\n\n"
    "## 9. Edge Cases and Exceptions"
)
# The conditional Portal section (§8) pushes Edge Cases to §9, and §2 carries the external audience.
PORTAL_DOC = VALID_DOC.replace("## 8. Edge Cases and Exceptions", PORTAL_BLOCK).replace(
    "- Team member: creates and updates tasks\n",
    "- Team member: creates and updates tasks\n- All external users: see their own tasks in the portal\n",
)
SECOND_PORTAL_SECTION = (
    "- **`Section Reports`** — external read-only view.\n"
    "  - list columns: Name\n"
)


class TestValidateRequirementsDocPortalSection(unittest.TestCase):
    def test_portal_doc_passes(self):
        # A plan that exposes a section to external users carries `## 8. Portal
        # section` and renumbers Edge Cases to `## 9`; both present and populated.
        validate_requirements_doc(PORTAL_DOC)  # must not raise

    def test_portal_present_but_edge_cases_not_renumbered_is_rejected(self):
        # With `## 8. Portal section` present, Edge Cases MUST be `## 9`. Leaving it
        # at `## 8` (a numbering clash) must fail with the expected §9 heading.
        doc = PORTAL_DOC.replace("## 9. Edge Cases and Exceptions", "## 8. Edge Cases and Exceptions")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("## 9. Edge Cases and Exceptions", str(ctx.exception))

    def test_portal_section_missing_portal_sections_marker_is_rejected(self):
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("portal sections:", str(ctx.exception))

    def test_portal_section_missing_external_access_marker_is_rejected(self):
        doc = PORTAL_DOC.replace("  - external access: read, create\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("external access:", str(ctx.exception))

    def test_external_access_marker_only_in_prose_is_rejected(self):
        # The markers are line-anchored labels, NOT bare substrings: a prose line that
        # merely CONTAINS "external access:" (e.g. a "no external access:" narrative) must
        # NOT satisfy the gate.
        doc = PORTAL_DOC.replace(
            "  - external access: read, create\n",
            "  - customers have no external access: internal fields stay hidden\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("external access:", str(ctx.exception))

    def test_portal_block_terminates_analytics_slice(self):
        # The §7 Analytics slice must END at `## 8. Portal section`, never fold §8 into the
        # §7.2 home-page check. Put an `- access rights:` line INSIDE the Portal block: a
        # home page must have NO access rights, so if the slice wrongly included §8 this
        # would fail. It must still PASS, proving the boundary terminates at the heading.
        doc = PORTAL_DOC.replace(
            "- portal sections: 1 (Tasks)\n",
            "- portal sections: 1 (Tasks)\n- access rights: All Employees\n",
        )
        validate_requirements_doc(doc)  # must not raise (analytics slice stops at ## 8. Portal section)

    def test_two_section_portal_missing_one_external_access_is_rejected(self):
        # `external access:` is required PER exposed section, not once for the whole §8.
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "- portal sections: 2 (Tasks, Reports)\n").replace(
            "  - external record scope: own contact\n\n",
            "  - external record scope: own contact\n" + SECOND_PORTAL_SECTION + "  - external record scope: all\n\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Section Reports", str(ctx.exception))
        self.assertIn("external access:", str(ctx.exception))

    def test_two_section_portal_with_both_levels_passes(self):
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "- portal sections: 2 (Tasks, Reports)\n").replace(
            "  - external record scope: own contact\n\n",
            "  - external record scope: own contact\n" + SECOND_PORTAL_SECTION
            + "  - external access: read\n  - external record scope: all\n\n",
        )
        validate_requirements_doc(doc)  # must not raise

    def test_portal_sections_count_must_match_blocks(self):
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "- portal sections: 2 (Tasks, Reports)\n")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("portal sections: 2", str(ctx.exception))

    def test_missing_external_record_scope_is_rejected(self):
        # Which records external users see is a decision with no default: an operation grant to
        # All external users reaches every record, so the plan must state the scope.
        doc = PORTAL_DOC.replace("  - external record scope: own contact\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("external record scope:", str(ctx.exception))

    def test_unknown_external_record_scope_value_is_rejected(self):
        doc = PORTAL_DOC.replace("external record scope: own contact", "external record scope: TBD")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("own contact, own account, all", str(ctx.exception))

    def test_near_miss_portal_heading_is_rejected(self):
        # `## 8. Portal Section` (wrong case) must not be treated as portal-absent.
        doc = PORTAL_DOC.replace("## 8. Portal section", "## 8. Portal Section")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("must be exactly '## 8. Portal section'", str(ctx.exception))

    def test_leftover_edge_cases_8_next_to_portal_is_rejected(self):
        doc = PORTAL_DOC.replace("## 9. Edge Cases and Exceptions", "## 8. Edge Cases and Exceptions\n\n## 9. Edge Cases and Exceptions")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("leftover", str(ctx.exception))

    def test_portal_after_edge_cases_is_rejected(self):
        # Move §8 Portal to the END, after §9 Edge Cases.
        head, _, tail = PORTAL_DOC.partition(PORTAL_BLOCK)
        portal_only = PORTAL_BLOCK.replace("\n\n## 9. Edge Cases and Exceptions", "")
        doc = head + "## 9. Edge Cases and Exceptions" + tail + "\n\n" + portal_only + "\n"
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("must come before", str(ctx.exception))

    def test_portal_list_column_without_carrier_is_rejected(self):
        # The external surface reuses §6 labels, so its titles need a §3 carrier too.
        doc = PORTAL_DOC.replace("  - list columns: Name, Status\n  - form fields: Name\n",
                                 "  - list columns: Name, Invented Field\n  - form fields: Name\n")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Portal title 'Invented Field'", str(ctx.exception))

    def test_portal_without_external_audience_in_roles_is_rejected(self):
        doc = PORTAL_DOC.replace("- All external users: see their own tasks in the portal\n", "")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("All external users", str(ctx.exception))

    def test_edge_cases_at_9_without_portal_is_rejected(self):
        # Edge Cases moves to §9 only when the Portal section takes §8.
        doc = VALID_DOC.replace("## 8. Edge Cases and Exceptions", "## 9. Edge Cases and Exceptions")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("missing required section: ## 8. Edge Cases and Exceptions", str(ctx.exception))

    def test_near_miss_portal_headings_are_rejected(self):
        # Each of these would otherwise be read as an internal-only plan, skipping every §8 check.
        for heading in ("## 8. Portal section (conditional)", "## 8. Portal section:", "## 8. Portal section - external",
                        "## 8. Portal sections", "## 9. Portal section", "### 8. Portal section", "## 8 Portal section"):
            with self.subTest(heading=heading):
                doc = PORTAL_DOC.replace("## 8. Portal section", heading).replace(
                    "## 9. Edge Cases and Exceptions", "## 8. Edge Cases and Exceptions"
                )
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("looks like the Portal section", str(ctx.exception))

    def test_edge_cases_heading_with_trailing_text_is_rejected(self):
        # The §8 slice ends at a whole-line heading, so trailing text would stretch it to the end of the plan.
        doc = PORTAL_DOC.replace("## 9. Edge Cases and Exceptions", "## 9. Edge Cases and Exceptions (draft)")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("missing required section: ## 9. Edge Cases and Exceptions", str(ctx.exception))

    def test_all_scope_with_write_operations_is_left_to_the_developer(self):
        # Read-only is the recommended default for `all`; widening it is the developer's agreed decision.
        doc = PORTAL_DOC.replace("external access: read, create", "external access: read, create, edit").replace(
            "external record scope: own contact", "external record scope: all"
        )
        validate_requirements_doc(doc)  # must not raise

    def test_portal_list_columns_do_not_stand_in_for_section_6(self):
        # §6 describes the internal surface; a §8 `list columns:` line must not satisfy its gate.
        doc = PORTAL_DOC.replace("- list columns: Name, Status\n- list filters: Status\n", "- list filters: Status\n", 1)
        self.assertIn("  - list columns: Name, Status", doc)
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("list columns:", str(ctx.exception))

    def test_portal_sections_line_without_a_count_is_rejected(self):
        for line in ("- portal sections: Tasks, Reports\n", "- portal sections:\n"):
            with self.subTest(line=line):
                doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", line)
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("must start with the number", str(ctx.exception))

    def test_missing_or_empty_external_workplace_is_rejected(self):
        for line in ("", "- external workplace:\n"):
            with self.subTest(line=line):
                doc = PORTAL_DOC.replace("- external workplace: new Portal workplace Task portal\n", line)
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("external workplace:", str(ctx.exception))

    def test_external_access_outside_the_operation_set_is_rejected(self):
        for value in ("", "full", "TBD", "read, approve"):
            with self.subTest(value=value):
                doc = PORTAL_DOC.replace("external access: read, create", f"external access: {value}".rstrip())
                with self.assertRaises(WorkflowError) as ctx:
                    validate_requirements_doc(doc)
                self.assertIn("read, create, edit, delete", str(ctx.exception))

    def test_external_access_operations_accept_backticks_and_case(self):
        for value in ("`read`", "Read, Create", "read, create, edit, delete"):
            with self.subTest(value=value):
                validate_requirements_doc(PORTAL_DOC.replace("external access: read, create", f"external access: {value}"))

    def test_external_record_scope_accepts_backticks_and_case(self):
        for value in ("`own contact`", "Own Contact", "own account", "ALL"):
            with self.subTest(value=value):
                validate_requirements_doc(PORTAL_DOC.replace("external record scope: own contact", f"external record scope: {value}"))

    def test_annotated_external_record_scope_is_rejected_with_the_value(self):
        # The build reads the value as one of three decisions, so an annotation is not accepted.
        doc = PORTAL_DOC.replace("external record scope: own contact", "external record scope: own contact (their tasks)")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("'external record scope: own contact (their tasks)'", str(ctx.exception))


class TestValidateRequirementsDocProvisioning(unittest.TestCase):
    def test_missing_or_value_less_provisioning_line_is_rejected(self):
        for label in ("roles to create:", "users to create:"):
            for replacement in ("", f"- {label}\n"):
                with self.subTest(label=label, replacement=replacement):
                    doc = VALID_DOC.replace(f"- {label} none\n", replacement)
                    with self.assertRaises(WorkflowError) as ctx:
                        validate_requirements_doc(doc)
                    self.assertIn(label, str(ctx.exception))

    def test_roles_to_create_outside_section_2_does_not_count(self):
        doc = VALID_DOC.replace("- roles to create: none\n", "").replace(
            "## 5. Business Logic\n", "## 5. Business Logic\n\n- roles to create: none\n"
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("roles to create:", str(ctx.exception))

    def test_planned_roles_and_users_pass(self):
        doc = VALID_DOC.replace(
            "- roles to create: none\n- users to create: none\n",
            "- roles to create: Support agents (team, under Support)\n"
            "- users to create: demo.agent (contact Demo Agent, internal, Support agents, Creatio license)\n",
        )
        validate_requirements_doc(doc)  # must not raise

class TestValidateRequirementsDocListLabels(unittest.TestCase):
    def test_roles_and_users_listed_as_sub_bullets_pass(self):
        doc = VALID_DOC.replace(
            "- roles to create: none\n- users to create: none\n",
            "- roles to create:\n"
            "  - Support agents — team, under Support\n"
            "  - Customers — functional role, under All external users\n"
            "- users to create:\n"
            "  - demo.customer — contact Demo Customer, external, Customers, portal license\n",
        )
        validate_requirements_doc(doc)  # must not raise

    def test_external_workplace_as_a_sub_bullet_passes(self):
        doc = PORTAL_DOC.replace(
            "- external workplace: new Portal workplace Task portal\n",
            "- external workplace:\n  - new Portal workplace Task portal\n",
        )
        validate_requirements_doc(doc)  # must not raise

    def test_label_followed_by_a_sibling_bullet_is_value_less(self):
        # A sibling at the same depth is the next item of the list, not the label's value.
        doc = VALID_DOC.replace("- roles to create: none\n", "- roles to create:\n")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("roles to create:", str(ctx.exception))

    def test_second_section_without_record_scope_is_rejected_by_name(self):
        # Record scope has no default, so every block carries its own; the first block's must not cover the second.
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "- portal sections: 2 (Tasks, Reports)\n").replace(
            "  - external record scope: own contact\n",
            "  - external record scope: own contact\n" + SECOND_PORTAL_SECTION + "  - external access: read\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Section Reports", str(ctx.exception))
        self.assertIn("no 'external record scope:' line", str(ctx.exception))

    def test_second_section_with_unknown_record_scope_is_rejected_by_name(self):
        doc = PORTAL_DOC.replace("- portal sections: 1 (Tasks)\n", "- portal sections: 2 (Tasks, Reports)\n").replace(
            "  - external record scope: own contact\n",
            "  - external record scope: own contact\n" + SECOND_PORTAL_SECTION
            + "  - external access: read\n  - external record scope: everyone\n",
        )
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(doc)
        self.assertIn("Section Reports", str(ctx.exception))
        self.assertIn("'external record scope: everyone'", str(ctx.exception))


@unittest.skipIf(NODE is None, "node is not available")
class TestPlanValidatorCli(unittest.TestCase):
    """The command the requirements runbook tells the agent to run."""

    def write_plan(self, text, newline="\n"):
        handle = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8", newline=newline)
        with handle:
            handle.write(text)
        self.addCleanup(Path(handle.name).unlink)
        return handle.name

    def test_valid_plan_from_a_file_passes(self):
        result = run_cli(self.write_plan(VALID_DOC))
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("Business Plan validation PASSED", result.stdout.decode().strip())

    def test_valid_plan_from_stdin_passes(self):
        result = run_cli(stdin=VALID_DOC)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("Business Plan validation PASSED", result.stdout.decode().strip())

    def test_windows_line_endings_and_bom_are_accepted(self):
        result = run_cli(self.write_plan("\ufeff" + VALID_DOC, newline="\r\n"))
        self.assertEqual(0, result.returncode, result.stderr)

    def test_utf16_plan_from_windows_powershell_is_accepted(self):
        handle = tempfile.NamedTemporaryFile(suffix=".md", delete=False)
        with handle:
            handle.write(b"\xff\xfe" + VALID_DOC.replace("\n", "\r\n").encode("utf-16-le"))
        self.addCleanup(Path(handle.name).unlink)
        result = run_cli(handle.name)
        self.assertEqual(0, result.returncode, result.stderr)

    def test_a_symlinked_entry_point_still_validates(self):
        link_dir = tempfile.mkdtemp()
        link = Path(link_dir) / "plan-validator.mjs"
        try:
            os.symlink(VALIDATOR, link)
        except (OSError, NotImplementedError):
            self.skipTest("symlinks are not available")
        self.addCleanup(lambda: (link.unlink(), os.rmdir(link_dir)))
        result = subprocess.run([NODE, str(link), str(link.with_suffix(".absent"))],
                                capture_output=True, check=False, timeout=60)
        self.assertEqual(2, result.returncode, "the CLI ran and reported the missing file")

    def test_invalid_plan_exits_1_with_the_reason_on_stderr(self):
        broken = VALID_DOC.replace("## 1. Business Outcome", "## 1. Outcome")
        with self.assertRaises(WorkflowError) as ctx:
            validate_requirements_doc(broken)
        result = run_cli(self.write_plan(broken))
        self.assertEqual(1, result.returncode)
        self.assertEqual(b"", result.stdout)
        self.assertEqual(str(ctx.exception), result.stderr.decode("utf-8").strip())

    def test_missing_file_exits_2(self):
        result = run_cli(str(Path(self.write_plan("x")).with_suffix(".absent")))
        self.assertEqual(2, result.returncode)

    def test_more_than_one_argument_exits_2(self):
        result = run_cli("a.md", "b.md")
        self.assertEqual(2, result.returncode)

    def test_internal_error_exits_70_with_one_stderr_line(self):
        plan = self.write_plan(VALID_DOC)
        with tempfile.TemporaryDirectory() as directory:
            preload = Path(directory) / "fail-plan-read.mjs"
            preload.write_text(
                'import fs from "node:fs/promises";\n'
                'import { syncBuiltinESMExports } from "node:module";\n'
                'const { readFile } = fs;\n'
                'fs.readFile = (path, ...args) => {\n'
                '  if (path === process.argv[2]) throw new Error("Plan read failed\\nProvider unavailable");\n'
                '  return readFile(path, ...args);\n'
                '};\n'
                'syncBuiltinESMExports();\n',
                encoding="utf-8",
            )
            result = subprocess.run(
                [NODE, "--import", preload.as_uri(), str(VALIDATOR), plan],
                capture_output=True,
                check=False,
                timeout=60,
            )
        self.assertEqual(70, result.returncode, result.stderr)
        self.assertEqual(
            ["Internal validator error: Plan read failed Provider unavailable"],
            result.stderr.decode("utf-8").splitlines(),
        )

    def test_decode_error_with_code_exits_70_not_2(self):
        plan = self.write_plan(VALID_DOC)
        with tempfile.TemporaryDirectory() as directory:
            preload = Path(directory) / "fail-plan-decode.mjs"
            preload.write_text(
                "const { readFileSync } = await import(\"node:fs\");\n"
                "const planText = readFileSync(process.argv[2], \"utf8\");\n"
                "const { decode } = TextDecoder.prototype;\n"
                "TextDecoder.prototype.decode = function (...args) {\n"
                "  const text = decode.apply(this, args);\n"
                "  if (text === planText) {\n"
                '    throw Object.assign(new Error("Decoder failed"), { code: "ERR_DECODER" });\n'
                "  }\n"
                "  return text;\n"
                "};\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                [NODE, "--import", preload.as_uri(), str(VALIDATOR), plan],
                capture_output=True,
                check=False,
                timeout=60,
            )
        self.assertEqual(70, result.returncode, result.stderr)
        self.assertEqual(
            ["Internal validator error: Decoder failed"],
            result.stderr.decode("utf-8").splitlines(),
        )


if __name__ == "__main__":
    unittest.main()

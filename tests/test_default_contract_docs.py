import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKILL_DIR = ROOT / "toolkit/skills/creatio-app-orchestrator"
SKILL = SKILL_DIR / "SKILL.md"
REFERENCES = SKILL_DIR / "references"
CONTRACT = REFERENCES / "orchestration-contract.md"
CHECKLIST = REFERENCES / "business-checklist.md"
ENVIRONMENT = REFERENCES / "environment-setup.md"
REQUIREMENTS = REFERENCES / "requirements-gathering.md"
IMPLEMENTATION = REFERENCES / "app-implementation.md"

# The Business Plan literals the docs prescribe are bound to the validator's own constants.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan_validator_node  # noqa: E402  (path set above)


AUTHORITY_DOCS = [
    CONTRACT,
    ROOT / "README.md",
    IMPLEMENTATION,
    SKILL,
]

WORKFLOW_ONLY_SCHEMA_DOCS = {
    SKILL: "get-guidance name=app-modeling",
    IMPLEMENTATION: "docs://mcp/guides/app-modeling",
}

ACTIVE_CONTRACT_SURFACE_DOCS = [
    ROOT / "README.md",
    SKILL,
    REQUIREMENTS,
]

DOC_PATHS = [
    CONTRACT,
    REQUIREMENTS,
    IMPLEMENTATION,
]

CANONICAL_FLOW_DOCS = [
    CONTRACT,
    ROOT / "README.md",
    IMPLEMENTATION,
    ENVIRONMENT,
]

FALLBACK_DOCS = [
    CONTRACT,
    ENVIRONMENT,
]

CHECKLIST_SOURCE_DOCS = [
    CONTRACT,
    REQUIREMENTS,
    CHECKLIST,
    ROOT / "README.md",
]

PRE_ANALYSIS_DOCS = [
    REQUIREMENTS,
    CHECKLIST,
]

FIRST_TURN_LATENCY_DOCS = [
    CONTRACT,
    REQUIREMENTS,
]

DOMAIN_EXPERTISE_DOCS = [
    CONTRACT,
    REQUIREMENTS,
    CHECKLIST,
]

STDIO_ONLY_DOCS = [
    CONTRACT,
    ENVIRONMENT,
    REQUIREMENTS,
    ROOT / "README.md",
    ROOT / "toolkit/skills/README.md",
]

DOT_STYLE_APPLICATION_TOOL_DOCS = [
    CONTRACT,
    ROOT / "README.md",
    CHECKLIST,
    REQUIREMENTS,
]

# clio MCP is reached only through the host's native tool-calls.
NATIVE_MCP_ONLY_DOCS = [
    CONTRACT,
    ROOT / "rules/creatio-app-orchestrator.mdc",
    ROOT / "installer/install.py",
    SKILL,
    ENVIRONMENT,
]

# native MCP and the local clio CLI must share one clio config / environment list.
SINGLE_CLIO_CONTEXT_DOCS = [
    CONTRACT,
    ENVIRONMENT,
]

# where each doc states the single-clio-context rule: (start marker, end marker).
# The docs name `agent-execution` in other places too (Load Order, Context), so the
# pointer is asserted inside this slice, not anywhere in the file.
SINGLE_CLIO_CONTEXT_SLICES = {
    CONTRACT: ("- How an agent reaches clio is clio's rule", "\n"),
    ENVIRONMENT: ("## MCP Transport And Single clio Context", "\n## "),
}

# a writable package context must be resolved before schema/page edits.
WRITABLE_PACKAGE_CONTEXT_DOCS = [
    CONTRACT,
    ENVIRONMENT,
    SKILL,
]

# a prompt URL with no matching environment is auto-registered with
# default Supervisor/Supervisor credentials, no confirmation turn; auth failure stops.
AUTO_REGISTER_PROMPT_URL_DOCS = [
    CONTRACT,
    ENVIRONMENT,
]

# adding a section for a named entity creates the app without an extra
# confirmation turn when no custom app exists yet.
DEFAULT_APP_CREATION_DOCS = [
    CONTRACT,
]

# run a clio MCP availability preflight before the first clio operation
# and fail fast with a prerequisites blocker when clio MCP is unavailable — never
# self-bootstrap the environment or degrade to another transport.
CLIO_MCP_PREFLIGHT_DOCS = [
    CONTRACT,
    SKILL,
    ENVIRONMENT,
]

# where each doc carries the preflight gate: (start marker, end marker). In the contract
# the gate starts at the Source Of Truth bullet that points at `agent-execution`.
CLIO_MCP_PREFLIGHT_SLICES = {
    CONTRACT: ("- How an agent reaches clio is clio's rule", "clio MCP transport preference"),
    SKILL: ("- **Run a clio MCP availability preflight", "\n"),
    ENVIRONMENT: ("## clio MCP Availability Preflight", "\n## "),
}

# every doc that describes how clio MCP is reached; none may route the agent to a
# transport other than the host's native tool-calls.
TRANSPORT_AWARE_DOCS = [
    CONTRACT,
    SKILL,
    ENVIRONMENT,
    ROOT / "rules/creatio-app-orchestrator.mdc",
    REQUIREMENTS,
]


def read_text(path):
    return path.read_text(encoding="utf-8")


def slice_between(text, start_marker, end_marker):
    # the text from start_marker up to the first end_marker after it
    start = text.index(start_marker)
    return text[start:text.index(end_marker, start + len(start_marker))]


def contains_any(text, markers):
    return any(marker in text for marker in markers)


def contains_all(text, markers):
    return all(marker in text for marker in markers)


class DefaultContractDocsTests(unittest.TestCase):
    def test_authority_docs_point_to_clio_mcp_contract(self):
        for path in AUTHORITY_DOCS:
            content = read_text(path)
            self.assertIn("get-tool-contract", content, str(path))
        agents_doc = read_text(CONTRACT)
        self.assertRegex(agents_doc, r"only authoritative source|single source of truth")
        self.assertRegex(agents_doc, r"must not define an independent MCP API contract|must not define an independent MCP contract")

    def test_docs_delegate_default_semantics_to_clio_guidance(self):
        for path in DOC_PATHS:
            content = read_text(path)
            self.assertTrue(
                contains_any(content, [
                    "docs://mcp/guides/app-modeling",
                    "current `clio` MCP guidance",
                    "current `clio` MCP contract",
                ]) or "default requirement" in content.lower(),
                str(path),
            )
        requirements_doc = read_text(REQUIREMENTS)
        self.assertTrue(
            contains_all(requirements_doc, [
                "`schema default`",
                "`ui default`",
                "visible BA draft",
            ])
        )

    def test_active_docs_delegate_canonical_mcp_guidance_to_clio_resources(self):
        delegation_hits = 0
        for path in CANONICAL_FLOW_DOCS:
            content = read_text(path)
            if "docs://mcp/guides/app-modeling" in content or "docs://mcp/guides/existing-app-maintenance" in content:
                delegation_hits += 1
        self.assertGreaterEqual(delegation_hits, 3)

    def test_active_docs_do_not_restate_clio_owned_field_level_contract_details(self):
        disallowed_markers = [
            "title-localizations",
            "description-localizations",
            "reference-schema-name",
            "update-operations",
            "seed-rows",
            "`default-value`",
            "`default-value-source`",
        ]
        for path in ACTIVE_CONTRACT_SURFACE_DOCS:
            content = read_text(path)
            for marker in disallowed_markers:
                self.assertNotIn(marker, content, f"{path}: {marker}")

    def test_docs_require_confirmed_or_assumed_checklist_sources(self):
        for path in CHECKLIST_SOURCE_DOCS:
            content = read_text(path)
            self.assertIn("confirmed", content, str(path))
            self.assertIn("assumed", content, str(path))

    def test_docs_require_pre_analysis_before_ba_draft(self):
        for path in PRE_ANALYSIS_DOCS:
            content = read_text(path)
            self.assertIn("pre-analysis", content, str(path))

    def test_docs_define_first_turn_latency_bootstrap_rule(self):
        for path in FIRST_TURN_LATENCY_DOCS:
            content = read_text(path).lower()
            self.assertIn("first", content, str(path))
            self.assertIn("latency", content, str(path))
            self.assertIn("structured input", content, str(path))
            self.assertIn("do not read large repository files", content, str(path))

    def test_docs_require_domain_expertise_for_recognizable_app_types(self):
        for path in DOMAIN_EXPERTISE_DOCS:
            content = read_text(path).lower()
            self.assertIn("domain expertise", content, str(path))
            self.assertTrue(
                "standard baseline" in content
                or "standard business attributes" in content
                or "standard baseline attributes" in content,
                str(path),
            )

    def test_docs_define_fixed_business_plan_rendering_contract(self):
        agents_doc = read_text(CONTRACT)
        self.assertTrue(contains_all(agents_doc, ["exact", "BA-style Business Plan structure"]))

        agent_doc = read_text(REQUIREMENTS)
        self.assertIn("Document Rendering Contract", agent_doc)
        self.assertIn("Hard Fail Conditions", agent_doc)
        self.assertTrue(contains_all(agent_doc, ["Use tables only", "## 3. Object Model"]))
        self.assertTrue(contains_all(agent_doc, ["object field tables", "prose summaries"]))
        self.assertIn("object metadata block", agent_doc)
        self.assertTrue(contains_all(agent_doc, ["Related list", "parent foreign key"]))
        self.assertNotIn("### 3.x Relationships", agent_doc)
        self.assertIn("## 1. Business Outcome", agent_doc)
        self.assertIn("## 2. Roles and Permissions", agent_doc)
        self.assertIn("## 3. Object Model", agent_doc)
        self.assertIn("## 6. UX Expectations", agent_doc)
        self.assertTrue(contains_all(agent_doc, ["`schema default`", "`ui default`", "visible BA draft"]))
        self.assertNotIn("## 6. Implementation-shaping decisions and assumptions", agent_doc)

        checklist_doc = read_text(CHECKLIST).lower()
        self.assertIn("business logic quality bar", checklist_doc)
        self.assertIn("markdown tables outside the object model section", checklist_doc)

    def test_docs_keep_persistence_and_internal_mechanics_out_of_ba_dialogue(self):
        agents_doc = read_text(CONTRACT).lower()
        self.assertIn("do not expose internal commands", agents_doc)

        agent02_doc = read_text(REQUIREMENTS).lower()
        self.assertIn("do not expose internal commands", agent02_doc)

    def test_docs_define_stdio_only_mcp_contract(self):
        legacy_mcp_url = "mcp" + "Url"
        legacy_frontend_label = "frontend MCP " + "URL"
        for path in STDIO_ONLY_DOCS:
            content = read_text(path)
            self.assertNotIn(legacy_mcp_url, content, str(path))
            self.assertNotIn(legacy_frontend_label, content, str(path))

    def test_active_policy_docs_do_not_embed_hand_written_contract_tables(self):
        disallowed_markers = [
            "Parameter | Type | Required",
            "Parameters (all kebab-case)",
            "Request Shapes",
            "Expected Response",
            "Tool name:",
            "All parameters are strings",
        ]
        for path in AUTHORITY_DOCS:
            content = read_text(path)
            for marker in disallowed_markers:
                self.assertNotIn(marker, content, f"{path}: {marker}")

    def test_authority_docs_do_not_present_exact_canonical_flows_as_repo_owned_mcp_truth(self):
        disallowed_flow_patterns = [
            r"create-app\s*->\s*sync-schemas\s*->\s*get-app-info",
            r"list-pages\s*->\s*get-page\s*->\s*sync-pages\s*->\s*get-page",
        ]
        for path in CANONICAL_FLOW_DOCS:
            content = read_text(path)
            for pattern in disallowed_flow_patterns:
                self.assertIsNone(re.search(pattern, content), f"{path}: {pattern}")

    def test_authority_docs_delegate_page_fallback_policy_to_clio_guidance(self):
        for path in FALLBACK_DOCS:
            content = read_text(path)
            self.assertIn("docs://mcp/guides/existing-app-maintenance", content, str(path))

    def test_repo_preserves_policy_surfaces(self):
        agents_doc = read_text(CONTRACT)
        self.assertTrue("Business context" in agents_doc or "Business Outcome" in agents_doc)
        self.assertTrue(
            "Users, access and ownership" in agents_doc
            or "Roles and Permissions" in agents_doc
        )
        self.assertIn("orchestration", agents_doc.lower())
        self.assertIn("approvals", agents_doc.lower())
        self.assertIn("business invariants", agents_doc.lower())

    def test_schema_docs_delegate_entity_and_schema_semantics_to_clio(self):
        disallowed_markers = [
            "BaseLookup",
            "PrimaryDisplayColumn",
            "defaultValueSource",
            "default-value-source",
            "title-localizations",
            "reference-schema-name",
            "seed-rows",
        ]
        for path, guidance in WORKFLOW_ONLY_SCHEMA_DOCS.items():
            content = read_text(path)
            self.assertIn("get-tool-contract", content, str(path))
            self.assertIn(guidance, content, str(path))
            for marker in disallowed_markers:
                self.assertNotIn(marker, content, f"{path}: {marker}")

    def test_authority_docs_do_not_restate_clio_owned_guidance_markers(self):
        disallowed_markers = [
            "canonical-main-entity-name",
            "scalar-only",
        ]
        scoped_docs = [
            ROOT / "README.md",
            SKILL,
            REQUIREMENTS,
        ]
        for path in scoped_docs:
            content = read_text(path)
            for marker in disallowed_markers:
                self.assertNotIn(marker, content, f"{path}: {marker}")

    def test_docs_do_not_use_dot_style_application_tool_names(self):
        for path in DOT_STYLE_APPLICATION_TOOL_DOCS:
            content = read_text(path)
            self.assertNotIn("application.create", content, str(path))
            self.assertNotIn("application.get_list", content, str(path))
            self.assertNotIn("application.get_info", content, str(path))


    def test_docs_route_page_edits_to_web_vs_mobile(self):
        # The entry surfaces route page edits to the clio guidance.
        for path in [CONTRACT, SKILL]:
            content = read_text(path)
            self.assertIn("get-guidance name=mobile-page-modification", content, str(path))
            self.assertRegex(content, r"(?i)web.{0,20}mobile|mobile.{0,20}web", str(path))
        requirements = read_text(REQUIREMENTS)
        self.assertIn("_MobileFormPage", requirements)
        self.assertRegex(requirements, r"(?i)web and mobile are separate")
        self.assertRegex(requirements, r"(?i)default to web")

    def test_docs_reach_clio_mcp_through_native_tool_calls_only(self):
        # every transport-aware doc routes clio MCP through native tool-calls and names
        # no second transport for the agent to fall back to.
        for path in NATIVE_MCP_ONLY_DOCS:
            content = read_text(path).lower()
            self.assertIn("native", content, str(path))
        for path in TRANSPORT_AWARE_DOCS:
            content = read_text(path).lower()
            for retired in ("mcp_client", "clio_mcp_preflight", "stdio wrapper", "escape hatch", "state b",
                            "json-rpc"):
                self.assertNotIn(retired, content, f"{path} names '{retired}'")
        agents = read_text(CONTRACT)
        start = agents.index("clio MCP availability preflight")
        section = agents[start:agents.index("clio MCP transport preference", start)]
        no_native = section[section.index("**No native clio tools surfaced"):]
        self.assertTrue(no_native.split(":", 1)[1].lstrip().startswith("STOP"),
                        "without native clio tools the preflight stops")
        self.assertIn("instead of degrading to another path", no_native)
        self.assertIn("clio MCP is reached only through the host's native tool-calls", section)

    def test_docs_require_single_clio_context(self):
        # native MCP and the local clio CLI must resolve the same clio
        # (one config / one registered-environments list) — no split-brain.
        # The rule itself is clio's (`agent-execution`, "MCP transport rules"); these docs point at it.
        self.assertEqual(set(SINGLE_CLIO_CONTEXT_SLICES), set(SINGLE_CLIO_CONTEXT_DOCS))
        for path, markers in SINGLE_CLIO_CONTEXT_SLICES.items():
            rule = slice_between(read_text(path), *markers).lower()
            self.assertTrue("single clio context" in rule or "one clio context" in rule, str(path))
            self.assertIn("get-guidance name=agent-execution", rule, str(path))

    def test_docs_require_writable_package_context_up_front(self):
        # a writable package context must be resolved before the first
        # schema/page edit, not discovered as a mid-run write rejection.
        for path in WRITABLE_PACKAGE_CONTEXT_DOCS:
            content = read_text(path).lower()
            self.assertIn("writable package context", content, str(path))
            self.assertIn("up front", content, str(path))
            self.assertIn("mid-run", content, str(path))

    def test_docs_auto_register_unregistered_prompt_url(self):
        # a Creatio URL in the prompt with no matching environment is
        # auto-registered with default Supervisor/Supervisor credentials and no
        # confirmation turn; an auth/registration failure stops with a clear error.
        for path in AUTO_REGISTER_PROMPT_URL_DOCS:
            content = read_text(path).lower()
            self.assertIn("auto-register", content, str(path))
            self.assertIn("supervisor", content, str(path))
            self.assertIn("without a confirmation turn", content, str(path))
            self.assertIn("stop with a clear error", content, str(path))

    def test_docs_auto_register_is_host_pattern_guarded(self):
        # RC-1: auto-register with default credentials must be
        # gated on a known Creatio host pattern and fall back to asking for
        # credentials otherwise (prompt-injection / untrusted-URL guard).
        for path in AUTO_REGISTER_PROMPT_URL_DOCS:
            content = read_text(path).lower()
            self.assertIn("known creatio host pattern", content, str(path))
            # RC-6/RC-7: the host pattern is a closed enumeration
            # of concrete patterns, not an open-ended "intranet" category.
            self.assertIn(".creatio.com", content, str(path))
            self.assertIn("localhost", content, str(path))
            # RC-13: 127.0.0.1 is part of the closed enumeration
            self.assertIn("127.0.0.1", content, str(path))
            self.assertNotIn("intranet", content, str(path))
            # RC-15: host taken from the authority component only,
            # with counter-examples for the cloud wildcards and the userinfo bypass.
            self.assertIn("authority", content, str(path))
            self.assertIn("creatio.com.attacker", content, str(path))
            self.assertIn("creatio.com@", content, str(path))
            # AC2 "do not retry with guessed credentials"
            self.assertIn("do not retry", content, str(path))
            # RC-17: cloud *.creatio.com is NOT in the
            # zero-confirmation tier — it requires a confirmation turn because the
            # subdomain provisioner is not guaranteed (tenancy trust boundary).
            self.assertIn("zero-confirmation", content, str(path))
            # RC-21: the :port suffix is stripped before host
            # matching, so the common local/dev case (host:88) still matches.
            self.assertIn(":port", content, str(path))
            self.assertIn("does match", content, str(path))
            # RC-22: the URL is passed as a discrete argv arg,
            # never shell-interpolated (path/query cannot inject metacharacters).
            self.assertIn("argv", content, str(path))
            # carve-out boundary that bounds the rule
            self.assertIn("ambiguous", content, str(path))
            # The zero-confirmation list is closed to localhost and
            # 127.0.0.1; wording that widens it to "internal dev" hosts, or names
            # specific internal host families, must not come back.
            self.assertNotIn("internal dev", content, str(path))
            self.assertNotIn("tscrm", content, str(path))
            self.assertNotIn("ts1-", content, str(path))
            self.assertIn("closed list", content, str(path))

    def test_docs_host_pattern_enumeration_consistent_across_docs(self):
        # RC-23: the host-pattern trust boundary is stated in
        # both orchestration-contract.md and the runbook; assert the pattern set is identical in
        # both so a future edit to one copy cannot silently drift from the other.
        agents = read_text(CONTRACT).lower()
        runbook = read_text(ENVIRONMENT).lower()
        host_pattern_tokens = [
            "*.creatio.com", "localhost", "127.0.0.1",
            "zero-confirmation", ":port", "authority",
        ]
        for token in host_pattern_tokens:
            self.assertIn(token, agents, f"orchestration-contract.md missing host-pattern token: {token}")
            self.assertIn(token, runbook, f"runbook missing host-pattern token: {token}")

    def test_docs_require_env_name_slug_sanitization(self):
        # RC-12/RC-14: the URL-derived <env_name> must be
        # sanitized to a safe slug before reaching reg-web-app, and the canonical
        # orchestration-contract.md contract must state it (not only the runbook).
        agents = read_text(CONTRACT).lower()
        runbook = read_text(ENVIRONMENT).lower()
        for content in (agents, runbook):
            self.assertIn("slug", content)
            self.assertIn("metacharacter", content)

    def test_docs_remind_default_password_rotation_after_auto_register(self):
        # RC-8: the runbook must remind the developer to rotate
        # the default Supervisor password after auto-registering a non-local env.
        content = read_text(ENVIRONMENT).lower()
        self.assertIn("change the default", content)
        self.assertIn("supervisor", content)
        self.assertIn("password", content)

    def test_docs_default_app_creation_without_confirmation(self):
        # adding a section for a named entity creates the app named after
        # that entity without an extra confirmation turn when no custom app exists.
        for path in DEFAULT_APP_CREATION_DOCS:
            content = read_text(path).lower()
            self.assertIn("add a section for a named entity", content, str(path))
            self.assertIn("without an extra confirmation turn", content, str(path))
            self.assertIn("askuserquestion", content, str(path))
            # RC-4: the "ambiguous" carve-out bounds the rule
            self.assertIn("ambiguous", content, str(path))

    def test_docs_require_clio_mcp_availability_preflight_and_fail_fast(self):
        # before the first clio operation, run an availability preflight;
        # when clio MCP is unavailable, stop with a prerequisites blocker (install
        # .NET, install clio, reg-web-app) and do NOT self-bootstrap the environment.
        # The gate fires when clio MCP is down, so `agent-execution` cannot be read then:
        # each doc keeps the short offline list and points at the article for the rest.
        # Every check reads the gate's own slice: the docs repeat these words elsewhere.
        self.assertEqual(set(CLIO_MCP_PREFLIGHT_SLICES), set(CLIO_MCP_PREFLIGHT_DOCS))
        for path, markers in CLIO_MCP_PREFLIGHT_SLICES.items():
            content = slice_between(read_text(path), *markers).lower()
            self.assertIn("availability preflight", content, str(path))
            self.assertIn("prerequisites blocker", content, str(path))
            # blocker enumerates the developer-owned prerequisites
            self.assertIn(".net", content, str(path))
            self.assertIn("reg-web-app", content, str(path))
            # no self-bootstrapping when clio MCP is unavailable
            self.assertIn("do not install", content, str(path))
            self.assertIn("executionpolicy", content, str(path))
            self.assertIn("do not edit the host's mcp configuration", content, str(path))
            self.assertIn("silently register", content, str(path))
            self.assertIn("get-guidance name=agent-execution", content, str(path))
        # the runbooks carry the gate in full; SKILL.md keeps the short list and points at them
        for path in (CONTRACT, ENVIRONMENT):
            content = slice_between(read_text(path), *CLIO_MCP_PREFLIGHT_SLICES[path]).lower()
            # registered-but-unresponsive is treated as unavailable, no indefinite retry
            self.assertIn("unresponsive", content, str(path))
            self.assertIn("retry indefinitely", content, str(path))

    def test_docs_make_the_preflight_a_deterministic_gate_with_a_connect_native_step(self):
        # The STOP decision is a gate, not prose the agent can reason past, and the
        # blocker tells the developer to connect native clio MCP, with a pointer to the
        # install docs for the per-host steps.
        for path in CLIO_MCP_PREFLIGHT_DOCS:
            content = read_text(path).lower()
            self.assertIn("deterministic gate", content, str(path))
            self.assertIn("native clio mcp", content, str(path))
            self.assertIn("connect", content, str(path))
            self.assertIn("install guide", content, str(path))
            self.assertNotIn("docs/install.md", content, str(path))
        for path in (CONTRACT, ENVIRONMENT):
            content = read_text(path).lower()
            self.assertIn("clio mcp-server", content, str(path))
            self.assertIn("session reload", content, str(path))

    def test_agents_preflight_section_has_no_hardcoded_per_agent_mcp_steps(self):
        # How you connect native MCP drifts per agent,
        # so the behavioral contract must NOT hardcode agent-specific steps (config.toml
        # edits, installer commands) inside the preflight section — those belong in the
        # install docs. Scope the check to the preflight section so the unrelated
        # installer mention elsewhere in orchestration-contract.md does not trip it.
        agents = read_text(CONTRACT)
        start = agents.index("clio MCP availability preflight")
        end = agents.index("clio MCP transport preference", start)
        section = agents[start:end].lower()
        self.assertNotIn("config.toml", section)
        self.assertNotIn("installer/install.py", section)
        # the generic recommendation + docs pointer DO live in the section
        self.assertIn("native mcp server", section)
        self.assertIn("install guide", section)

    def test_agents_preflight_gives_actionable_how_to_and_reload_caveat(self):
        # The blocker is actionable and honest: it says WHERE the per-host connect steps
        # live, the developer applies any config snippet (applying it is self-bootstrap),
        # and enabling native MCP usually needs a session reload.
        agents = read_text(CONTRACT)
        start = agents.index("clio MCP availability preflight")
        section = agents[start:agents.index("clio MCP transport preference", start)].lower()
        self.assertIn("config snippet", section)
        self.assertIn("the developer applies", section)
        self.assertIn("self-bootstrap", section)
        self.assertIn("session reload", section)
        self.assertIn("do not edit the host's mcp configuration", section)

    def test_environment_setup_calls_dataforge_status_through_clio_run(self):
        # `dataforge-status` is a long-tail tool: it is reached through `clio-run`,
        # never called natively as if it were resident.
        content = read_text(ENVIRONMENT)
        start = content.index("### 7. DataForge availability check")
        section = content[start:content.index("\n### ", start + 1)]
        self.assertIn("`dataforge-status`", section)
        self.assertIn("clio-run", section)
        self.assertIn("resident=false", section)
        self.assertNotIn("resident=true", section)

    def test_workplace_analytics_flow_anchors_survive_in_impl_runbook(self):
        # §7.2 (workplace analytics) is prose in the implementation runbook. Pin the
        # load-bearing steps of the flow so a future rewrite cannot silently drop the
        # home-page-to-workplace binding and regress to the shared FreedomDashboards.
        # We anchor the FLOW (not exact clio tool call names, which are resolved at
        # runtime via get-tool-contract), plus the "do not use FreedomDashboards" guard.
        impl = read_text(IMPLEMENTATION)
        self.assertTrue(contains_all(impl, [
            "BaseHomePage",
            "SysWorkplace.HomePageUId",
            "SysModuleInWorkplace",
        ]), "app-implementation.md must keep the §7.2 home-page-to-workplace binding flow")
        # AC3's rule is NEGATIVE: app analytics must NOT be on FreedomDashboards. A
        # presence-only check would still pass if a rewrite flipped the guidance to
        # place analytics ON FreedomDashboards, so assert the prohibition phrasing.
        self.assertRegex(impl, r"(?i)(never|do not|not)[^\n]{0,80}FreedomDashboards")
        self.assertIn("Known limitation (shared workplace)", impl)
        # The pre-write clobber check is the safety-critical §7.2 fix. Names alone
        # (BaseHomePage / SysWorkplace.HomePageUId) do not prove the guard survives a
        # rewrite, so assert the actual safety SEMANTICS: read the current binding
        # BEFORE writing, and require confirmation instead of silently overwriting.
        # Use [\s\S] (not [^\n]): the runbook prose is hard-wrapped, so these phrases
        # legitimately span source lines.
        self.assertRegex(impl, r"(?i)pre-write clobber check")
        self.assertRegex(impl, r"(?i)read[\s\S]{0,80}HomePageUId[\s\S]{0,40}first")
        self.assertRegex(impl, r"(?i)(confirm|confirmation|approv)[\s\S]{0,80}overwrit")
        self.assertRegex(impl, r"(?i)silent(?:ly)?[\s\S]{0,30}overwrit")
        # Hard-stop imperative (not just "please confirm"): a plain STOP + do-not-call-
        # the-write-tool until the developer echoes back the exact prior HomePageUId,
        # and recording the prior value so an accidental clobber is detectable.
        self.assertRegex(impl, r"(?i)STOP[\s\S]{0,80}do\s*\*{0,2}\s*not[\s\S]{0,40}write\s+tool")
        self.assertRegex(impl, r"(?i)echoed\s+back\s+the\s+exact\s+prior")
        self.assertRegex(impl, r"(?i)record\s+the\s+prior\s+value\s+in\s+the\s+implementation\s+report")
        # Criterion 6: dashboard access grants must ship as PACKAGE DATA via
        # `dashboard-rights` (otherwise the grant is lost on transfer). This is the
        # sibling §7 rule that otherwise had no drift protection.
        self.assertRegex(impl, r"(?i)dashboard-rights[\s\S]{0,120}(survive|package|transfer)")

    def test_prose_section_count_matches_required_sections(self):
        # The Business Plan section count is asserted in prose across several docs. Bind the
        # prose count to the single source of truth (REQUIRED_REQUIREMENTS_SECTIONS)
        # so a future add/remove of a section fails here until the prose is updated.
        n = len(plan_validator_node.constants()["REQUIRED_REQUIREMENTS_SECTIONS"])
        count_docs = [
            CONTRACT,
            CHECKLIST,
            REQUIREMENTS,
        ]
        for path in count_docs:
            doc = read_text(path)
            # the canonical numeric count must be stated ...
            self.assertIn(f"{n}-section", doc, f"{path} must state the '{n}-section' count")
            # ... and no stale off-by-one count may survive
            for stale in (n - 1, n + 1):
                self.assertNotIn(f"{stale}-section", doc, f"{path} has a stale '{stale}-section' count")
        # the retired literal "7-section"/"seven sections" phrasing must be gone
        for path in count_docs:
            doc = read_text(path).lower()
            self.assertNotIn("seven sections", doc, f"{path} has stale 'seven sections'")

    def test_portal_section_contract_is_in_lockstep(self):
        # The conditional `## 8. Portal section` contract is spread across the runbook (the spec), the
        # orchestrator SKILL, orchestration-contract.md and the discovery checklist, and enforced by the validator. Bind
        # every doc's literals to the validator constants so a rename in one place fails here.
        wv = plan_validator_node.constants()
        matches = plan_validator_node.regex_matches
        full_contract = [
            wv["PORTAL_HEADING"],
            wv["EDGE_CASES_HEADING_WITH_PORTAL"],
            "portal sections:",
            "external workplace:",
            "external access:",
            "external record scope:",
            wv["EXTERNAL_AUDIENCE_ROLE"],
        ]
        for path in (REQUIREMENTS, SKILL):
            doc = read_text(path)
            for literal in full_contract:
                self.assertIn(literal, doc, f"{path} must carry the Portal section literal '{literal}'")
        for path in (CONTRACT, CHECKLIST):
            doc = read_text(path)
            for literal in (wv["PORTAL_HEADING"], "external workplace:", "external record scope:"):
                self.assertIn(literal, doc, f"{path} must carry the Portal section literal '{literal}'")
        # The validator's label regexes must accept the literals the docs prescribe.
        self.assertTrue(matches("PORTAL_SECTIONS_LABEL_RE", "- portal sections: 1 (Requests)"))
        self.assertTrue(matches("PORTAL_SECTIONS_COUNT_RE", "- portal sections: 1 (Requests)"))
        self.assertTrue(matches("EXTERNAL_WORKPLACE_LABEL_RE", "- external workplace: new Portal workplace Service portal"))
        self.assertTrue(matches("EXTERNAL_ACCESS_LABEL_RE", "  - external access: read"))
        for operation in wv["EXTERNAL_ACCESS_OPERATIONS"]:
            self.assertIn(f"`{operation}`", read_text(REQUIREMENTS),
                          f"the runbook must document the external access operation '{operation}'")
        runbook = read_text(REQUIREMENTS)
        scope_start = runbook.index("- `external record scope:` per exposed section")
        scope_bullet = runbook[scope_start:runbook.index("\n\n", scope_start)]
        for value in wv["EXTERNAL_RECORD_SCOPE_VALUES"]:
            self.assertTrue(matches("EXTERNAL_RECORD_SCOPE_LABEL_RE", f"  - external record scope: {value}"))
            self.assertIn(f"`{value}`", scope_bullet,
                          f"the record-scope bullet must document the value '{value}'")

    def test_schema_naming_runs_before_the_object_model_is_drafted(self):
        # The plan's Object Model fixes the codes and titles the implementation creates, so the naming
        # skill has to shape them while the plan is drafted, not only when the schemas are written.
        runbook = read_text(REQUIREMENTS)
        read_first = runbook[runbook.index("## Read First"):runbook.index("## Preconditions")]
        self.assertIn("`creatio-schema-naming` skill, before drafting `## 3. Object Model`", read_first,
                      "the BA stage must load the naming skill before the Object Model")
        object_model = runbook.index("`## 3. Object Model` must define the core business objects.")
        rule = runbook.index("Before drafting it, invoke the `creatio-schema-naming` skill")
        self.assertLess(object_model, rule, "the rule belongs to the Object Model contract")
        self.assertLess(rule, runbook.index("For each object block, include:", object_model),
                        "the rule comes before the object block contract it governs")
        skill = read_text(SKILL)
        self.assertIn("invoke it **before drafting `## 3. Object Model`** of the Business Plan", skill,
                      "the orchestrator's naming rule must cover the planning stage")

    def test_portal_sections_are_built_through_the_portal_sections_guide(self):
        # The plan's Portal section only decides WHAT is exposed; the writes that open a section to every
        # external user are sequenced and guarded by the clio guide, so the build must route there after the
        # navigation placement and the roles it relies on.
        impl = read_text(IMPLEMENTATION)
        portal = impl.index("#### Open the portal sections to external users")
        self.assertLess(impl.index("#### Place the app"), portal,
                        "the portal step runs after the navigation placement")
        self.assertLess(portal, impl.index("### 5. Build analytics dashboards"),
                        "the portal step belongs to the navigation step")
        portal_step = impl[portal:impl.index("### 5. Build analytics dashboards")]
        for literal in ("get-guidance name=portal-sections", "external workplace:", "external access:",
                        "external record scope:", "unknown-topic error", "do not report the portal section as done",
                        "leave the section internal-only"):
            self.assertIn(literal, portal_step, f"the portal step must state '{literal}'")
        self.assertIn("get-guidance name=portal-sections",
                      read_text(REQUIREMENTS),
                      "the plan handoff must name the guide the build applies §8 through")

    def test_role_and_user_provisioning_contract_is_in_lockstep(self):
        # The navigation placement grants the planned roles, so a runbook that provisions them later
        # would place the app for an audience that does not exist yet.
        planning_docs = (
            REQUIREMENTS,
            CHECKLIST,
            SKILL,
        )
        for path in planning_docs:
            doc = read_text(path)
            for literal in ("roles to create:", "users to create:"):
                self.assertIn(literal, doc, f"{path} must carry the provisioning literal '{literal}'")

        impl = read_text(IMPLEMENTATION)
        provision = impl.index("#### Provision the planned roles and users first")
        self.assertLess(provision, impl.index("#### Place the app"),
                        "roles must be provisioned before the navigation placement that grants them")
        provision_step = impl[provision:impl.index("#### Place the app")]
        for literal in ("get-guidance name=administration", "manage-role", "manage-user", "manage-license",
                        "never passes through the agent", "only the external roles", "unknown-topic error"):
            self.assertIn(literal, provision_step, f"the provisioning step must state '{literal}'")
        matches = plan_validator_node.regex_matches
        self.assertTrue(matches("ROLES_TO_CREATE_LABEL_RE", "- roles to create: none"))
        self.assertTrue(matches("USERS_TO_CREATE_LABEL_RE", "- users to create: none"))
        self.assertIn("Provision the planned roles and users first",
                      read_text(SKILL))

    def test_static_access_rights_literal_is_consistent(self):
        # The static dashboard access grant `access rights: All Employees` is stated
        # in several docs and pinned by the validator regex. Bind them together so a
        # rename in one place cannot drift from the others (same drift-guard rationale
        # as the section-count test above).
        literal = "access rights: All Employees"
        docs = [
            REQUIREMENTS,
            IMPLEMENTATION,
            CHECKLIST,
            SKILL,
        ]
        for path in docs:
            self.assertIn(literal, read_text(path), f"{path} must state '{literal}'")
        # the validator pins the same literal value in DASHBOARD_ACCESS_RIGHTS_RE
        self.assertIn("All Employees", plan_validator_node.constants()["DASHBOARD_ACCESS_RIGHTS_RE"]["regex"])


if __name__ == "__main__":
    unittest.main()

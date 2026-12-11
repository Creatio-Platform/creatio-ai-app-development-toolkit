"""Python access to `toolkit/engines/plan-validator/plan-validator.mjs` for the test suite.

The validator ships as a Node module. The tests drive it through `node`, so a
check here exercises the exact code the agent runs. The module path travels in
`PLAN_VALIDATOR`, not in argv: the module runs its CLI when argv[1] names it.
"""

import json
import os
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VALIDATOR = ROOT / "toolkit/engines/plan-validator/plan-validator.mjs"
NODE = shutil.which("node")

_CALL_FUNCTION = """
import { pathToFileURL } from "node:url";
const mod = await import(pathToFileURL(process.env.PLAN_VALIDATOR).href);
let input = "";
for await (const chunk of process.stdin) input += chunk;
const content = JSON.parse(input);
try {
  mod.validateRequirementsDoc(content);
  process.stdout.write(JSON.stringify({ ok: true }));
} catch (error) {
  if (!(error instanceof mod.WorkflowError)) throw error;
  process.stdout.write(JSON.stringify({ ok: false, message: error.message }));
}
"""

_DUMP_CONSTANTS = """
import { pathToFileURL } from "node:url";
const mod = await import(pathToFileURL(process.env.PLAN_VALIDATOR).href);
const out = {};
for (const [name, value] of Object.entries(mod)) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
  out[name] = value instanceof RegExp ? { regex: value.source, flags: value.flags } : value;
}
process.stdout.write(JSON.stringify(out));
"""

_REGEX_TEST = """
import { pathToFileURL } from "node:url";
const mod = await import(pathToFileURL(process.env.PLAN_VALIDATOR).href);
const [name, text] = JSON.parse(process.argv[1]);
const re = new RegExp(mod[name].source, mod[name].flags.replace("g", "").replace("y", ""));
process.stdout.write(JSON.stringify(re.test(text)));
"""


class WorkflowError(Exception):
    """The plan breaks the requirements contract; the message is the validator's."""


def _node_module(script, *args, stdin=""):
    if NODE is None:
        raise RuntimeError("node is required to run the plan validator tests")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", script, *args],
        input=stdin.encode("utf-8"),
        env={**os.environ, "PLAN_VALIDATOR": str(VALIDATOR)},
        capture_output=True,
        check=False,
        timeout=60,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", "replace"))
    return json.loads(result.stdout.decode("utf-8"))


def validate_requirements_doc(content):
    """Run `validateRequirementsDoc`; raise WorkflowError with its message on failure."""
    outcome = _node_module(_CALL_FUNCTION, stdin=json.dumps(content))
    if not outcome["ok"]:
        raise WorkflowError(outcome["message"])


def constants():
    """The module's exported UPPER_SNAKE constants; a RegExp becomes {regex, flags}."""
    return _node_module(_DUMP_CONSTANTS)


def regex_matches(name, text):
    """Whether the exported RegExp `name` matches somewhere in `text`."""
    return _node_module(_REGEX_TEST, json.dumps([name, text]))


def run_cli(*args, stdin=None):
    """Run the validator as the agent does; returns the CompletedProcess."""
    if NODE is None:
        raise RuntimeError("node is required to run the plan validator tests")
    return subprocess.run(
        [NODE, str(VALIDATOR), *args],
        input=None if stdin is None else stdin.encode("utf-8"),
        capture_output=True,
        check=False,
        timeout=60,
    )

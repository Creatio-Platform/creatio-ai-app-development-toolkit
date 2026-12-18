"""The release publishes the portable skill set as a zip with its SHA-512.

scripts/pack-portable-set.mjs packs a built set into bytes that depend only on its files, and
scripts/portable-release-notes.mjs writes the set's part of the release notes. Both are Node scripts;
the tests drive them through ``node``, so a missing Node fails them instead of skipping them.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "scripts" / "pack-portable-set.mjs"
NOTES = ROOT / "scripts" / "portable-release-notes.mjs"
BUILD = ROOT / "scripts" / "build-release.mjs"
FETCH = ROOT / "scripts" / "fetch-knowledge-manifest.sh"
RELEASE = ROOT / ".github" / "workflows" / "release.yml"
PR = ROOT / ".github" / "workflows" / "pr.yml"
SHA512 = "ab" * 64


def node(*args):
    executable = shutil.which("node")
    if executable is None:
        raise RuntimeError("node is needed to run the portable set scripts")
    return subprocess.run([executable, *map(str, args)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)


def temp_dir(test):
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    return Path(tmp.name)


def write_set(base, skills, version="1.0.0"):
    """A built set: index.json and skills/<name>/ with the files given for each skill."""
    index = {"format": 1, "version": version, "skills": []}
    for name, files in skills.items():
        folder = base / "skills" / name
        for rel, data in files.items():
            path = folder / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
        index["skills"].append({"name": name, "kind": "wrapper", "version": version, "minClioVersion": "8.1.0",
                                "articles": [], "path": "skills/" + name, "sha256": "0" * 64})
    base.mkdir(parents=True, exist_ok=True)
    (base / "index.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    return base


def skill_manifest(name, version):
    return json.dumps({"name": name, "kind": "wrapper", "version": version, "minClioVersion": "8.1.0", "articles": []})


SKILLS = {
    "creatio-schema-naming": {
        "SKILL.md": "---\nname: creatio-schema-naming\n---\nNames.\n",
        "references/b.md": "b\n",
        "references/Z.md": "Z\n",
        "references/a.svg": b"<svg/>\r\n",
    },
    "creatio-branding-orchestrator": {"SKILL.md": "---\nname: creatio-branding-orchestrator\n---\n"},
}


class PackTests(unittest.TestCase):
    def pack(self, set_dir, archive=None):
        archive = archive or (temp_dir(self) / "set.zip")
        return node(PACK, set_dir, archive), archive

    def test_the_same_files_give_the_same_bytes_whatever_their_times(self):
        first = write_set(temp_dir(self) / "set", SKILLS)
        second = temp_dir(self) / "set"
        shutil.copytree(first, second)
        for path in second.rglob("*"):
            os.utime(path, (1_600_000_000, 1_600_000_000))
        result_a, archive_a = self.pack(first)
        result_b, archive_b = self.pack(second)
        self.assertEqual(0, result_a.returncode, result_a.stderr)
        self.assertEqual(0, result_b.returncode, result_b.stderr)
        self.assertEqual(archive_a.read_bytes(), archive_b.read_bytes())

    def test_entries_are_files_in_code_unit_order_stored_with_a_fixed_time_and_mode(self):
        result, archive = self.pack(write_set(temp_dir(self) / "set", SKILLS))
        self.assertEqual(0, result.returncode, result.stderr)
        with zipfile.ZipFile(archive) as zf:
            infos = zf.infolist()
            self.assertEqual(b"", zf.comment)
        names = [info.filename for info in infos]
        self.assertEqual(sorted(names), names)
        self.assertEqual(
            ["index.json",
             "skills/creatio-branding-orchestrator/SKILL.md",
             "skills/creatio-schema-naming/SKILL.md",
             "skills/creatio-schema-naming/references/Z.md",
             "skills/creatio-schema-naming/references/a.svg",
             "skills/creatio-schema-naming/references/b.md"],
            names,
        )
        for info in infos:
            self.assertEqual(zipfile.ZIP_STORED, info.compress_type, info.filename)
            self.assertEqual((1980, 1, 1, 0, 0, 0), info.date_time, info.filename)
            self.assertEqual(3, info.create_system, info.filename)
            self.assertEqual(0o100644, info.external_attr >> 16, info.filename)
            self.assertEqual(0, info.flag_bits, info.filename)
            self.assertEqual(b"", info.extra, info.filename)

    def test_the_archive_unpacks_to_the_set_byte_for_byte(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        result, archive = self.pack(set_dir)
        self.assertEqual(0, result.returncode, result.stderr)
        out = temp_dir(self)
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(out)
        files = sorted(p.relative_to(set_dir).as_posix() for p in set_dir.rglob("*") if p.is_file())
        self.assertEqual(files, sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()))
        for rel in files:
            self.assertEqual((set_dir / rel).read_bytes(), (out / rel).read_bytes(), rel)

    @unittest.skipIf(os.name == "nt", "Windows keeps no executable bit")
    def test_an_executable_file_keeps_its_bit(self):
        set_dir = write_set(temp_dir(self) / "set", {"creatio-schema-naming": {"SKILL.md": "x\n", "run.sh": "#!/bin/sh\n"}})
        (set_dir / "skills" / "creatio-schema-naming" / "run.sh").chmod(0o755)
        result, archive = self.pack(set_dir)
        self.assertEqual(0, result.returncode, result.stderr)
        with zipfile.ZipFile(archive) as zf:
            modes = {info.filename: info.external_attr >> 16 for info in zf.infolist()}
        self.assertEqual(0o100755, modes["skills/creatio-schema-naming/run.sh"])
        self.assertEqual(0o100644, modes["skills/creatio-schema-naming/SKILL.md"])

    def test_a_link_is_refused(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        try:
            os.symlink(set_dir / "index.json", set_dir / "skills" / "creatio-schema-naming" / "link.json")
        except (OSError, NotImplementedError) as error:
            self.skipTest("no symbolic links here: {0}".format(error))
        result, archive = self.pack(set_dir)
        self.assertEqual(1, result.returncode)
        self.assertIn("symbolic link in the set", result.stderr.decode("utf-8"))
        self.assertFalse(archive.exists())

    def test_a_name_outside_printable_ascii_is_refused(self):
        set_dir = write_set(temp_dir(self) / "set", {"creatio-schema-naming": {"SKILL.md": "x\n", "ü.md": "x\n"}})
        result, archive = self.pack(set_dir)
        self.assertEqual(1, result.returncode)
        self.assertIn("outside printable ASCII", result.stderr.decode("utf-8"))
        self.assertFalse(archive.exists())

    @unittest.skipIf(os.name == "nt", "these names cannot be created on Windows")
    def test_a_name_ntfs_cannot_hold_is_refused(self):
        for bad in ("a\\b.md", "a:b.md", "con.md", "Nul .txt", "notes.", "notes "):
            with self.subTest(name=bad):
                set_dir = write_set(temp_dir(self) / "set", {"creatio-schema-naming": {"SKILL.md": "x\n", bad: "x\n"}})
                result, archive = self.pack(set_dir)
                self.assertEqual(1, result.returncode)
                self.assertIn("is not a name NTFS holds", result.stderr.decode("utf-8"))
                self.assertFalse(archive.exists())

    def test_names_that_differ_only_in_letter_case_are_refused(self):
        set_dir = write_set(temp_dir(self) / "set", {"creatio-schema-naming": {"SKILL.md": "x\n", "Notes.md": "a\n"}})
        (set_dir / "skills" / "creatio-schema-naming" / "notes.md").write_bytes(b"b\n")
        if len(list((set_dir / "skills" / "creatio-schema-naming").iterdir())) != 3:
            self.skipTest("this file system folds letter case")
        result, archive = self.pack(set_dir)
        self.assertEqual(1, result.returncode)
        self.assertIn("only in letter case", result.stderr.decode("utf-8"))
        self.assertFalse(archive.exists())

    def test_a_fixed_set_packs_to_a_known_sha512(self):
        # Catches a change to the format itself (field, order, time, mode), which the determinism test cannot see.
        set_dir = temp_dir(self) / "set"
        (set_dir / "skills" / "x").mkdir(parents=True)
        (set_dir / "index.json").write_bytes(b"{}\n")
        (set_dir / "skills" / "x" / "SKILL.md").write_bytes(b"x\n")
        result, archive = self.pack(set_dir)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(
            "5a9b87d130bf56cf5bca8837ae11ff0f98c20425c25c2d1c821449688f3428de"
            "3a17f5d4f5d7a00f7a138e74651420438b83ffb229bf0f19e56d45c480a2fbbd",
            hashlib.sha512(archive.read_bytes()).hexdigest(),
        )

    def test_a_folder_without_index_json_is_refused(self):
        folder = temp_dir(self) / "set"
        (folder / "skills").mkdir(parents=True)
        result, _ = self.pack(folder)
        self.assertEqual(1, result.returncode)
        self.assertIn("not a built portable skill set", result.stderr.decode("utf-8"))

    def test_an_existing_archive_is_not_overwritten(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        archive = temp_dir(self) / "set.zip"
        archive.write_bytes(b"earlier")
        result, _ = self.pack(set_dir, archive)
        self.assertEqual(1, result.returncode)
        self.assertEqual(b"earlier", archive.read_bytes())

    def test_the_archive_may_not_go_inside_the_set(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        result, archive = self.pack(set_dir, set_dir / "set.zip")
        self.assertEqual(1, result.returncode)
        self.assertIn("inside the set", result.stderr.decode("utf-8"))
        self.assertFalse(archive.exists())

    def test_the_repository_set_survives_the_round_trip_through_its_archive(self):
        work = temp_dir(self)
        built = node(BUILD, "--out", work / "set")
        self.assertEqual(0, built.returncode, built.stderr)
        result, archive = self.pack(work / "set", work / "set.zip")
        self.assertEqual(0, result.returncode, result.stderr)
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(work / "unpacked")
        checked = node(BUILD, "--check-built", work / "unpacked")
        self.assertEqual(0, checked.returncode, checked.stderr)


class NotesTests(unittest.TestCase):
    def notes(self, set_dir, *extra, sha512=SHA512):
        return node(NOTES, "--set", set_dir, "--archive", "creatio-toolkit-portable-1.1.0.zip", "--sha512", sha512, *extra)

    def test_the_first_release_lists_the_set_and_its_checksum(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS, version="1.1.0")
        result = self.notes(set_dir)
        self.assertEqual(0, result.returncode, result.stderr)
        text = result.stdout.decode("utf-8")
        self.assertIn("### 🧳 Portable skill set", text)
        self.assertIn("`creatio-toolkit-portable-1.1.0.zip`", text)
        self.assertIn("`creatio-toolkit-portable-1.1.0.zip.sha512`", text)
        self.assertIn("\n" + SHA512 + "\n", text)
        self.assertIn("Set version 1.1.0", text)
        self.assertIn("| `creatio-branding-orchestrator` | wrapper | 1.1.0 | 8.1.0 |", text)
        self.assertIn("first release of the portable skill set", text)
        self.assertNotIn("Since", text)
        self.assertFalse(any(line.startswith("**") for line in text.splitlines()),
                         "a bold line would compete with the release hook")

    def test_changes_are_measured_against_the_previous_set(self):
        old_skills = {
            "creatio-schema-naming": {"SKILL.md": "old\n", "skill.json": skill_manifest("creatio-schema-naming", "1.0.0")},
            "creatio-branding-orchestrator": {"SKILL.md": "same\n",
                                              "skill.json": skill_manifest("creatio-branding-orchestrator", "1.0.0")},
            "creatio-old-skill": {"SKILL.md": "gone\n"},
        }
        new_skills = {
            "creatio-schema-naming": {"SKILL.md": "new\n", "skill.json": skill_manifest("creatio-schema-naming", "1.1.0"),
                                      "references/added.md": "x\n"},
            "creatio-branding-orchestrator": {"SKILL.md": "same\n",
                                              "skill.json": skill_manifest("creatio-branding-orchestrator", "1.1.0")},
            "creatio-ui-guidelines": {"SKILL.md": "fresh\n"},
        }
        previous = write_set(temp_dir(self) / "previous", old_skills, version="1.0.0")
        current = write_set(temp_dir(self) / "current", new_skills, version="1.1.0")
        result = self.notes(current, "--previous", previous)
        self.assertEqual(0, result.returncode, result.stderr)
        text = result.stdout.decode("utf-8")
        self.assertIn("| Skill | Kind | Version | Minimum clio | Since 1.0.0 |", text)
        self.assertIn("| `creatio-branding-orchestrator` | wrapper | 1.1.0 | 8.1.0 | unchanged |", text)
        self.assertIn("| `creatio-schema-naming` | wrapper | 1.1.0 | 8.1.0 | changed: `SKILL.md`, `references/added.md` |", text)
        self.assertIn("| `creatio-ui-guidelines` | wrapper | 1.1.0 | 8.1.0 | new |", text)
        self.assertIn("Removed since 1.0.0: `creatio-old-skill`.", text)
        self.assertNotIn("first release", text)

    def test_a_checksum_that_is_not_sha512_is_refused(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        result = self.notes(set_dir, sha512="ab" * 32)
        self.assertEqual(1, result.returncode)
        self.assertIn("128 lowercase hex digits", result.stderr.decode("utf-8"))

    def test_a_skill_name_that_leads_outside_skills_is_refused(self):
        set_dir = write_set(temp_dir(self) / "set", SKILLS)
        previous = write_set(temp_dir(self) / "previous", SKILLS)
        for base in (set_dir, previous):
            index = json.loads((base / "index.json").read_text(encoding="utf-8"))
            index["skills"][0]["name"] = "../../outside"
            (base / "index.json").write_text(json.dumps(index), encoding="utf-8")
        result = self.notes(set_dir, "--previous", previous)
        self.assertEqual(1, result.returncode)
        self.assertIn("is not a skill name", result.stderr.decode("utf-8"))

def step(workflow, name):
    match = re.search(r"\n      - name: " + re.escape(name) + r"\n(?P<body>(?:(?: {8,}.*)?\n)+?)(?= {0,6}\S|\Z)", workflow)
    if match is None:
        raise AssertionError("no step named {0!r}".format(name))
    return match.group("body")


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.release = RELEASE.read_text(encoding="utf-8")
        self.pr = PR.read_text(encoding="utf-8")

    def test_one_clio_knowledge_pin_serves_the_pr_checks_and_the_release(self):
        for workflow in (self.release, self.pr):
            self.assertIn('MANIFEST=$(bash scripts/fetch-knowledge-manifest.sh "$RUNNER_TEMP")', workflow)
            self.assertNotIn("clio-knowledge/releases/download", workflow)
        script = FETCH.read_text(encoding="utf-8")
        self.assertRegex(script, r'\nTAG="\d+\.\d+\.\d+"\n')
        self.assertRegex(script, r'\nSHA256="[0-9a-f]{64}"\n')

    def test_the_release_builds_checks_and_packs_the_set_before_anything_is_published(self):
        build = step(self.release, "Build and check the portable skill set")
        self.assertIn('node scripts/build-release.mjs --knowledge "$CLIO_KNOWLEDGE_MANIFEST" --out /tmp/portable-skills', build)
        self.assertIn("python3 tests/test_architecture_rules.py --built /tmp/portable-skills", build)
        pack = step(self.release, "Pack the portable skill set archive and its SHA-512")
        self.assertIn('PZIP="creatio-toolkit-portable-${RELEASE_VERSION}.zip"', pack)
        self.assertIn('node scripts/pack-portable-set.mjs /tmp/portable-skills "/tmp/$PZIP"', pack)
        self.assertIn("node scripts/build-release.mjs --check-built /tmp/portable-unpacked", pack)
        self.assertIn('sha512sum "$PZIP" > "$PZIP.sha512"', pack)
        invariant = self.release.index("INVARIANT: every step below this line")
        for name in ("Build and check the portable skill set", "Pack the portable skill set archive and its SHA-512",
                     "Write the portable skill set's release notes", "Dry-run — upload the portable release candidate"):
            self.assertLess(self.release.index("- name: " + name), invariant, name)
            self.assertNotIn("!inputs.dry_run", step(self.release, name), name)

    def test_the_portable_archive_has_its_own_attestation_outside_a_dry_run(self):
        full = step(self.release, "Attest build provenance for the release asset")
        self.assertIn("subject-path: /tmp/creatio-ai-app-development-toolkit-${{ env.RELEASE_VERSION }}.zip\n", full)
        self.assertNotIn("portable", full)
        portable = step(self.release, "Attest build provenance for the portable skill set archive")
        self.assertIn("if: ${{ !inputs.dry_run }}", portable)
        self.assertIn("subject-path: /tmp/creatio-toolkit-portable-${{ env.RELEASE_VERSION }}.zip", portable)

    def test_the_release_publishes_the_archive_its_checksum_and_its_notes(self):
        create = step(self.release, "Create GitHub Release with asset")
        self.assertIn("cat /tmp/portable_notes.md >> /tmp/release_notes.md", create)
        self.assertLess(create.index('HOOK="$(sed'), create.index("cat /tmp/portable_notes.md"))
        assets = re.findall(r'^\s+"(/tmp/[^"]+)"', create, re.MULTILINE)
        self.assertEqual(
            ["/tmp/creatio-ai-app-development-toolkit-${RELEASE_VERSION}.zip",
             "/tmp/creatio-ai-app-development-toolkit-${RELEASE_VERSION}.zip.sha256",
             "/tmp/creatio-toolkit-portable-${RELEASE_VERSION}.zip",
             "/tmp/creatio-toolkit-portable-${RELEASE_VERSION}.zip.sha512"],
            assets,
        )

    def test_the_full_zip_stays_the_first_zip_a_client_finds(self):
        # The Creatio setup wizard installs the first `.zip` asset the GitHub API lists, and the API lists a release's
        # assets by name (on the draft portable-1.18.0-beta.1, the portable zip was uploaded first and listed second).
        create = step(self.release, "Create GitHub Release with asset")
        zips = sorted(p for p in re.findall(r'^\s+"/tmp/([^"]+)"', create, re.MULTILINE) if p.endswith(".zip"))
        self.assertEqual("creatio-ai-app-development-toolkit-${RELEASE_VERSION}.zip", zips[0])
        self.assertEqual(2, len(zips))

    def test_a_set_of_another_version_fails_a_release_and_warns_in_a_dry_run(self):
        pack = step(self.release, "Pack the portable skill set archive and its SHA-512")
        self.assertIn("DRY_RUN: ${{ inputs.dry_run }}", pack)
        self.assertIn("SET_VERSION=$(jq -r .version /tmp/portable-skills/index.json)", pack)
        check = pack[pack.index('if [ "$SET_VERSION" != "$RELEASE_VERSION" ]'):pack.index("rm -rf")]
        self.assertIn('if [ "$DRY_RUN" = "true" ]; then\n              echo "::warning::', check)
        self.assertIn("else\n              echo \"ERROR: The portable set is version", check)
        self.assertIn("exit 1", check)
        self.assertLess(pack.index("SET_VERSION="), pack.index("node scripts/pack-portable-set.mjs"))

    def test_a_dry_run_uploads_the_candidate(self):
        upload = step(self.release, "Dry-run — upload the portable release candidate")
        self.assertIn("if: ${{ inputs.dry_run }}", upload)
        for path in ("/tmp/creatio-toolkit-portable-${{ env.RELEASE_VERSION }}.zip",
                     "/tmp/creatio-toolkit-portable-${{ env.RELEASE_VERSION }}.zip.sha512",
                     "/tmp/portable_notes.md"):
            self.assertIn(path, upload)

    def test_the_notes_compare_with_a_verified_previous_archive(self):
        notes = step(self.release, "Write the portable skill set's release notes")
        self.assertIn('sha512sum -c "$PREV_ZIP.sha512"', notes)
        self.assertIn("--previous /tmp/portable-previous/set", notes)
        self.assertIn("node scripts/portable-release-notes.mjs --set /tmp/portable-skills", notes)
        self.assertIn("> /tmp/portable_notes.md", notes)

    def test_the_notes_need_no_earlier_release(self):
        notes = step(self.release, "Write the portable skill set's release notes")
        self.assertIn("gh release list --exclude-drafts --json tagName,isLatest", notes)
        self.assertNotIn("|| true", notes)
        self.assertIn('if [ -n "$PREV" ]; then', notes)

    def test_the_knowledge_manifest_folder_is_created_when_missing(self):
        self.assertIn('mkdir -p "$DIR"', FETCH.read_text(encoding="utf-8"))

    def test_pr_checks_upload_the_archive_the_release_would_publish(self):
        pack = step(self.pr, "Pack the portable skill set archive")
        self.assertIn("node scripts/pack-portable-set.mjs dist/portable-skills", pack)
        self.assertIn('sha512sum "$ZIP" > "$ZIP.sha512"', pack)
        upload = step(self.pr, "Upload the portable skill set archive")
        self.assertIn("name: portable-archive", upload)


if __name__ == "__main__":
    unittest.main()

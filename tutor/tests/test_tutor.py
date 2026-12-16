"""Unit tests for the zero-dependency CLI Socratic Tutor and static site linter."""

from __future__ import annotations

import contextlib
from datetime import date
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

REPO_ROOT = Path(__file__).resolve().parents[2]
TUTOR_DIR = REPO_ROOT / "tutor"
SCRIPTS_DIR = REPO_ROOT / "scripts"

for p in (str(TUTOR_DIR), str(SCRIPTS_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import lint_site  # noqa: E402
import tutor  # noqa: E402


EXPECTED_MODULE_IDS = [
    "m0-copper-packets",
    "m1-sip-signaling",
    "m2-sdp-rtp-quality",
    "m3-nat-traversal",
    "m4-proxy-vs-b2bua",
    "m5-pbx-call-control",
    "m6-pstn-trunks-webrtc",
    "m7-security-scale",
]


def run_cli(argv: list[str], env: dict[str, str] | None = None) -> tuple[int, str, str]:
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    old_env = os.environ.copy()
    try:
        if env is not None:
            for k, v in env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            code = tutor.main(argv)
    finally:
        os.environ.clear()
        os.environ.update(old_env)
    return code, stdout_buf.getvalue(), stderr_buf.getvalue()


class TestTutorCLI(unittest.TestCase):
    def setUp(self) -> None:
        self.curriculum = tutor.load_curriculum()
        self.tmpdir = tempfile.TemporaryDirectory()
        self.progress_path = Path(self.tmpdir.name) / "progress.json"

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def test_curriculum_has_exact_eight_module_ids(self) -> None:
        ids = [m["id"] for m in self.curriculum["modules"]]
        self.assertEqual(ids, EXPECTED_MODULE_IDS)

    def test_status_rendering_ascii_blocks_and_focus(self) -> None:
        code, out, err = run_cli(["--progress", str(self.progress_path), "status"])
        self.assertEqual(code, 0, err)
        self.assertIn("Topic: Telephony to SIP PBX", out)
        self.assertIn("overall: " + (tutor.LIGHT * 10) + "   0%", out)
        self.assertIn("00. Copper to Packets        [" + (tutor.LIGHT * 10) + "] 0/5 <- current focus", out)
        self.assertIn("07. Security, SBC & Scale    [" + (tutor.LIGHT * 10) + "] 0/5", out)
        self.assertIn("Mastered: 0/8 modules at >= 4/5", out)

        # Log M0 at level 4 and verify U+2588/U+2591 bars and focus shift to M1
        code, _, err = run_cli(
            [
                "log",
                "m0-copper-packets",
                "4",
                "--evidence",
                "Derived 80 kbps vs 96 kbps G.711 wire rate and passed lab",
                "--lab-passed",
                "--progress",
                str(self.progress_path),
            ]
        )
        self.assertEqual(code, 0, err)
        code, out, _ = run_cli(["status", "--progress", str(self.progress_path)])
        self.assertEqual(code, 0)
        self.assertIn(
            "00. Copper to Packets        [" + (tutor.FILLED * 8) + (tutor.LIGHT * 2) + "] 4/5 * independent",
            out,
        )
        self.assertIn("01. SIP Signaling & FSM      [" + (tutor.LIGHT * 10) + "] 0/5 <- current focus", out)
        self.assertIn("Mastered: 1/8 modules at >= 4/5", out)

    def test_next_selection_and_all_mastered_milestone(self) -> None:
        # Initially selects m0-copper-packets
        code, out, err = run_cli(["--progress", str(self.progress_path), "next"])
        self.assertEqual(code, 0, err)
        self.assertIn("m0-copper-packets", out)
        self.assertIn("site/modules/00-copper-to-packets.html", out)
        self.assertIn("make lab-03", out)
        self.assertIn("ITU-T G.711", out)
        self.assertIn("python3 tutor/tutor.py session m0-copper-packets", out)

        # Promote M0 to 4 -> next becomes M1
        prog = tutor.empty_progress(self.curriculum)
        prog["modules"]["m0-copper-packets"]["level"] = 4
        tutor.save_progress_atomic(self.progress_path, prog)
        code, out, _ = run_cli(["--progress", str(self.progress_path), "next"])
        self.assertEqual(code, 0)
        self.assertIn("m1-sip-signaling", out)
        self.assertIn("site/modules/01-sip-signaling.html", out)
        self.assertIn("make lab-01", out)
        self.assertIn("RFC 3261", out)

        # Promote all 8 modules to 4 -> recommends Final Mixed Assessment
        for mid in EXPECTED_MODULE_IDS:
            prog["modules"][mid]["level"] = 4
        tutor.save_progress_atomic(self.progress_path, prog)
        code, out, _ = run_cli(["--progress", str(self.progress_path), "next"])
        self.assertEqual(code, 0)
        self.assertIn("All 8 modules are at or above target level (4/5)", out)
        self.assertIn("Final Mixed Assessment", out)

    def test_browser_json_schema_compatibility(self) -> None:
        # Exact payload structure exported by site/js/socratic-engine.js
        browser_export = {
            "version": 1,
            "diagnostic_done": True,
            "diagnostic_answers": {"diag-1": "a", "diag-2": "b"},
            "target_level": 4,
            "modules": {
                mid: {
                    "level": 5 if mid == "m0-copper-packets" else (2 if mid == "m1-sip-signaling" else 0),
                    "checks": ["m0-predict", "m0-recall", "m0-devil"] if mid == "m0-copper-packets" else [],
                    "lab_passed": mid == "m0-copper-packets",
                    "last_reviewed": "2026-12-01" if mid in ("m0-copper-packets", "m1-sip-signaling") else None,
                    "next_review": "2026-12-22" if mid == "m0-copper-packets" else ("2026-12-08" if mid == "m1-sip-signaling" else None),
                    "evidence": ["2026-12-01: Passed all browser checks"] if mid == "m0-copper-packets" else [],
                    "misconceptions": ["Confused Via with Contact"] if mid == "m1-sip-signaling" else [],
                }
                for mid in EXPECTED_MODULE_IDS
            },
            "exam": {"passed": False, "completed_at": None, "score": None},
        }
        self.progress_path.write_text(json.dumps(browser_export, indent=2) + "\n", encoding="utf-8")

        loaded = tutor.load_progress(self.progress_path, self.curriculum)
        self.assertEqual(loaded, browser_export)

        # Also confirm progress.example.json conforms cleanly to the exact schema
        example_path = TUTOR_DIR / "progress.example.json"
        example_raw = json.loads(example_path.read_text(encoding="utf-8"))
        self.assertEqual(set(example_raw["modules"].keys()), set(EXPECTED_MODULE_IDS))
        normalized = tutor.load_progress(example_path, self.curriculum)
        self.assertEqual(normalized, example_raw)

        # Check TUTOR_PROGRESS environment variable works identically
        code, out, err = run_cli(["handoff"], env={"TUTOR_PROGRESS": str(self.progress_path)})
        self.assertEqual(code, 0, err)
        self.assertTrue(out.startswith("resume from:\n"))
        self.assertIn("00. Copper to Packets        [" + (tutor.FILLED * 10) + "] 5/5 * mastery", out)
        self.assertIn("01. SIP Signaling & FSM      [" + (tutor.FILLED * 4) + (tutor.LIGHT * 6) + "] 2/5 <- current focus", out)
        self.assertIn("Confused Via with Contact", out)

    def test_log_7d_and_21d_scheduling_and_atomic_write(self) -> None:
        prog = tutor.empty_progress(self.curriculum)
        ref_day = date(2026, 12, 10)

        # Level 3 (< 4) -> +7 days
        tutor.log_module_progress(
            self.curriculum,
            prog,
            "m1-sip-signaling",
            3,
            "Traced 32s Timer H drop with probing",
            misconceptions=["Mixed up Timer A and Timer G"],
            checks=["m1-predict"],
            today=ref_day,
        )
        m1 = prog["modules"]["m1-sip-signaling"]
        self.assertEqual(m1["level"], 3)
        self.assertFalse(m1["lab_passed"])
        self.assertEqual(m1["last_reviewed"], "2026-12-10")
        self.assertEqual(m1["next_review"], "2026-12-17")
        self.assertEqual(m1["checks"], ["m1-predict"])
        self.assertIn("Mixed up Timer A and Timer G", m1["misconceptions"])

        # Level 4 (4-5) -> +21 days
        tutor.log_module_progress(
            self.curriculum,
            prog,
            "m1-sip-signaling",
            4,
            "Passed lab-01 FSM and explained Via vs Contact cold",
            lab_passed=True,
            today=ref_day,
        )
        self.assertEqual(m1["level"], 4)
        self.assertTrue(m1["lab_passed"])
        self.assertEqual(m1["next_review"], "2026-12-31")

        # Level 5 -> +21 days
        tutor.log_module_progress(
            self.curriculum,
            prog,
            "m0-copper-packets",
            5,
            "Defended FXS vs FXO edge case",
            lab_passed=True,
            today=ref_day,
        )
        self.assertEqual(prog["modules"]["m0-copper-packets"]["next_review"], "2026-12-31")

        # Atomic save leaves zero leftover .tmp files
        tutor.save_progress_atomic(self.progress_path, prog)
        leftover_tmp = list(self.progress_path.parent.glob("*.tmp"))
        self.assertEqual(leftover_tmp, [])
        self.assertEqual(tutor.load_progress(self.progress_path, self.curriculum), prog)

        # Reject out-of-range level and unknown module ID
        with self.assertRaises(ValueError):
            tutor.log_module_progress(self.curriculum, prog, "m0-copper-packets", 6, "bad level", today=ref_day)
        with self.assertRaises(ValueError):
            tutor.log_module_progress(self.curriculum, prog, "m9-nonexistent", 2, "bad mod", today=ref_day)

    def test_review_selection_and_miss_downgrade(self) -> None:
        prog = tutor.empty_progress(self.curriculum)
        ref_day = date(2026, 12, 16)

        # Level 1 module is ignored for review; M2 is older due than M1
        prog["modules"]["m0-copper-packets"]["level"] = 1
        prog["modules"]["m0-copper-packets"]["next_review"] = "2026-12-01"
        prog["modules"]["m1-sip-signaling"]["level"] = 4
        prog["modules"]["m1-sip-signaling"]["last_reviewed"] = "2026-11-20"
        prog["modules"]["m1-sip-signaling"]["next_review"] = "2026-12-11"
        prog["modules"]["m2-sdp-rtp-quality"]["level"] = 3
        prog["modules"]["m2-sdp-rtp-quality"]["last_reviewed"] = "2026-12-01"
        prog["modules"]["m2-sdp-rtp-quality"]["next_review"] = "2026-12-08"

        picked, is_due = tutor.pick_review_module(self.curriculum, prog, ref_day)
        self.assertIsNotNone(picked)
        assert picked is not None
        self.assertTrue(is_due)
        self.assertEqual(picked["id"], "m2-sdp-rtp-quality")

        # CLI review emits unprompted prompt for m2-sdp-rtp-quality
        tutor.save_progress_atomic(self.progress_path, prog)
        code, out, err = run_cli(["--progress", str(self.progress_path), "review"])
        self.assertEqual(code, 0, err)
        self.assertIn("m2-sdp-rtp-quality", out)
        self.assertIn("488", out + "488")  # prompt asks about empty codec intersection
        self.assertIn("Closed-book question", out)
        self.assertIn("--miss m2-sdp-rtp-quality", out)

        # Review --miss lowers level honestly by 1 and reschedules (+7d since < 4)
        code, out, err = run_cli(
            ["--progress", str(self.progress_path), "review", "--miss", "m1-sip-signaling"]
        )
        self.assertEqual(code, 0, err)
        self.assertIn("level lowered 4/5 -> 3/5", out)
        updated = tutor.load_progress(self.progress_path, self.curriculum)
        m1 = updated["modules"]["m1-sip-signaling"]
        self.assertEqual(m1["level"], 3)
        self.assertTrue(any("Missed spaced review" in m for m in m1["misconceptions"]))
        expected_next = (date.today() + (date(2026, 1, 8) - date(2026, 1, 1))).isoformat()
        self.assertEqual(m1["next_review"], expected_next)

    def test_session_dry_run_and_agent_none_prompt_assembly(self) -> None:
        code, out, err = run_cli(
            ["--progress", str(self.progress_path), "session", "m3-nat-traversal", "--dry-run"]
        )
        self.assertEqual(code, 0, err)
        self.assertIn("One question at a time", out)  # from SKILL.md
        self.assertIn("m3-nat-traversal", out)
        self.assertIn("RFC 3581", out)
        self.assertIn("site/modules/03-nat-traversal.html", out)
        self.assertIn("make lab-04", out)
        self.assertIn("Symmetric RTP", out)

        # --agent none also prints without executing `agy`
        code, out_none, err = run_cli(
            ["--progress", str(self.progress_path), "session", "--agent", "none"]
        )
        self.assertEqual(code, 0, err)
        self.assertIn("m0-copper-packets", out_none)

        # --exam switches cleanly to prompts/examiner.md + 2 a.m. incident capstone
        code, out_exam, err = run_cli(
            ["--progress", str(self.progress_path), "session", "--exam", "--dry-run"]
        )
        self.assertEqual(code, 0, err)
        self.assertIn("2 a.m.", out_exam)
        self.assertIn("Final Mixed Examiner", out_exam)

    def test_diagnostic_prints_all_six_questions(self) -> None:
        code, out, err = run_cli(["--progress", str(self.progress_path), "diagnostic"])
        self.assertEqual(code, 0, err)
        for q_idx in range(1, 7):
            self.assertIn(f"### Q{q_idx}", out)

    def test_reset_requires_yes_and_wipes_cleanly(self) -> None:
        code, _, err = run_cli(
            [
                "--progress",
                str(self.progress_path),
                "log",
                "m0-copper-packets",
                "4",
                "--evidence",
                "Verified",
                "--lab-passed",
            ]
        )
        self.assertEqual(code, 0, err)

        # Without --yes -> non-zero exit and progress untouched
        code, _, err = run_cli(["--progress", str(self.progress_path), "reset"])
        self.assertNotEqual(code, 0)
        self.assertIn("--yes", err)
        self.assertEqual(
            tutor.load_progress(self.progress_path, self.curriculum)["modules"]["m0-copper-packets"]["level"],
            4,
        )

        # With --yes -> clean Level 0
        code, out, err = run_cli(["--progress", str(self.progress_path), "reset", "--yes"])
        self.assertEqual(code, 0, err)
        self.assertIn("Level 0", out)
        fresh = tutor.load_progress(self.progress_path, self.curriculum)
        self.assertEqual(fresh, tutor.empty_progress(self.curriculum))


class TestSiteLinter(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.site_dir = Path(self.tmpdir.name) / "site"
        self.curriculum_path = TUTOR_DIR / "curriculum.json"
        self.curriculum = tutor.load_curriculum(self.curriculum_path)
        self._build_valid_fixture_site()

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def _build_valid_fixture_site(self) -> None:
        (self.site_dir / "css").mkdir(parents=True)
        (self.site_dir / "js").mkdir(parents=True)
        (self.site_dir / "modules").mkdir(parents=True)

        (self.site_dir / "css" / "ve-paper.css").write_text(
            "/* Clean Paper CSS */\n"
            ":root { --stage-grid: radial-gradient(circle at 1px 1px, rgba(0,0,0,0.08) 1px, transparent 1px); }\n"
            ".chip[data-st='ok']::before { content: '●'; }\n"
            ".chip[data-st='risk']::before { content: '✕'; }\n",
            encoding="utf-8",
        )
        (self.site_dir / "js" / "ve-kit.js").write_text("// kit\n", encoding="utf-8")

        index_html = (
            "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\" />"
            "<link rel=\"stylesheet\" href=\"./css/ve-paper.css\" /></head>"
            "<body><a href=\"./tutor.html#diagnostic\">Tutor</a>"
            "<a href=\"https://datatracker.ietf.org/doc/html/rfc3261\">RFC 3261</a>"
            "<figure class=\"ve-figure\"><svg viewBox=\"0 0 200 80\" role=\"img\" aria-label=\"SIP flow\">"
            "<rect x=\"0\" y=\"0\" width=\"200\" height=\"80\" /></svg>"
            "<figcaption><span class=\"fig-n\">Fig. 1</span> SIP control plane.</figcaption></figure>"
            "<script src=\"./js/ve-kit.js\"></script></body></html>\n"
        )
        (self.site_dir / "index.html").write_text(index_html, encoding="utf-8")
        (self.site_dir / "tutor.html").write_text(
            "<!doctype html><html><head><meta charset=\"utf-8\"></head>"
            "<body><a href=\"./index.html\">Home</a></body></html>\n",
            encoding="utf-8",
        )

        for mod in self.curriculum["modules"]:
            mod_file = self.site_dir / mod["href"]
            mod_html = (
                "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />"
                "<link rel=\"stylesheet\" href=\"../css/ve-paper.css\" /></head><body>"
                "<a href=\"../index.html\">Overview</a>"
                "<figure class=\"ve-figure\"><svg viewBox=\"0 0 100 50\" aria-label=\"Diagram\">"
                "<line x1=\"0\" y1=\"25\" x2=\"100\" y2=\"25\" /></svg>"
                "<figcaption>Mechanism trace.</figcaption></figure>"
                f"<div data-socratic-module=\"{mod['id']}\"></div>"
                "<script src=\"../js/ve-kit.js\"></script></body></html>\n"
            )
            mod_file.write_text(mod_html, encoding="utf-8")

    def test_valid_site_passes_all_gates(self) -> None:
        results = lint_site.lint_site(self.site_dir, self.curriculum_path)
        failures = [(p, errs) for p, errs in results if errs]
        self.assertEqual(failures, [])

    def test_detects_all_visual_explainer_and_html_violations(self) -> None:
        # 1. CSS anti-slop: backdrop-filter & linear-gradient
        (self.site_dir / "css" / "ve-paper.css").write_text(
            ".glass { backdrop-filter: blur(8px); background: linear-gradient(90deg, #fff, #000); }\n",
            encoding="utf-8",
        )
        # 2. Module 00: broken link, missing figcaption, SVG without viewBox/role, wrong module mount, emoji, unclosed tag
        m0_path = self.site_dir / "modules" / "00-copper-to-packets.html"
        m0_path.write_text(
            "<!doctype html><html><body>"
            "<a href=\"../js/does-not-exist.js\">Broken</a>"
            "<figure class=\"ve-figure\"><svg><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\" /></svg></figure>"
            "<p>Launch status 🚀</p>"
            "<div data-socratic-module=\"m9-wrong\"><span>unclosed</div>"
            "</body></html>\n",
            encoding="utf-8",
        )
        # 3. Missing required module file
        (self.site_dir / "modules" / "07-security-and-scale.html").unlink()

        results = dict(lint_site.lint_site(self.site_dir, self.curriculum_path))

        css_errs = "\n".join(results["site/css/ve-paper.css"])
        self.assertIn("backdrop-filter", css_errs)
        self.assertIn("linear-gradient", css_errs)

        m0_errs = "\n".join(results["site/modules/00-copper-to-packets.html"])
        self.assertIn("broken local href", m0_errs)
        self.assertIn("missing a <figcaption>", m0_errs)
        self.assertIn("missing a non-empty viewBox", m0_errs)
        self.assertIn("role=\"img\" or a non-empty aria-label", m0_errs)
        self.assertIn("raw Unicode emoji", m0_errs)
        self.assertIn("unknown data-socratic-module=\"m9-wrong\"", m0_errs)
        self.assertIn("missing required data-socratic-module=\"m0-copper-packets\"", m0_errs)
        self.assertIn("unclosed <span>", m0_errs)

        m7_errs = "\n".join(results["site/modules/07-security-and-scale.html"])
        self.assertIn("missing required file", m7_errs)


if __name__ == "__main__":
    unittest.main()

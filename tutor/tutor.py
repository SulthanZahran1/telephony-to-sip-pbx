#!/usr/bin/env python3
"""Zero-dependency Python 3.11+ CLI Socratic Tutor for Telephony to SIP PBX.

Shares the exact progress.json schema (version 1) with site/js/socratic-engine.js
so learners can move seamlessly between site/tutor.html and this CLI.
"""

from __future__ import annotations

import argparse
from datetime import date, timedelta
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from typing import Any

TUTOR_DIR = Path(__file__).resolve().parent
REPO_ROOT = TUTOR_DIR.parent
CURRICULUM_PATH = TUTOR_DIR / "curriculum.json"
SKILL_PATH = TUTOR_DIR / "SKILL.md"
PROMPTS_DIR = TUTOR_DIR / "prompts"
DEFAULT_PROGRESS_PATH = TUTOR_DIR / "progress.json"

FILLED = "\u2588"
LIGHT = "\u2591"
LEVEL_LABELS = (
    "unaware",
    "heard of it",
    "can follow along",
    "can do with help",
    "independent",
    "mastery",
)


def load_curriculum(path: Path = CURRICULUM_PATH) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or not isinstance(data.get("modules"), list):
        raise ValueError(f"Invalid curriculum schema in {path}")
    return data


def empty_progress(curriculum: dict[str, Any]) -> dict[str, Any]:
    target = int(curriculum.get("target_level", 4))
    modules: dict[str, dict[str, Any]] = {}
    for mod in curriculum["modules"]:
        modules[mod["id"]] = {
            "level": 0,
            "checks": [],
            "lab_passed": False,
            "last_reviewed": None,
            "next_review": None,
            "evidence": [],
            "misconceptions": [],
        }
    return {
        "version": 1,
        "diagnostic_done": False,
        "diagnostic_answers": {},
        "target_level": target,
        "modules": modules,
        "exam": {
            "passed": False,
            "completed_at": None,
            "score": None,
        },
    }


def _clamp_level(value: Any) -> int:
    try:
        num = int(value)
    except (TypeError, ValueError):
        return 0
    return max(0, min(5, num))


def normalize_progress(raw: dict[str, Any], curriculum: dict[str, Any]) -> dict[str, Any]:
    """Merge any browser-exported or CLI-written JSON cleanly onto schema v1."""
    base = empty_progress(curriculum)
    if not isinstance(raw, dict):
        return base

    base["version"] = 1
    base["diagnostic_done"] = bool(raw.get("diagnostic_done", False))
    if isinstance(raw.get("diagnostic_answers"), dict):
        base["diagnostic_answers"] = dict(raw["diagnostic_answers"])
    if raw.get("target_level") is not None:
        base["target_level"] = max(1, min(5, int(raw["target_level"])))

    raw_exam = raw.get("exam")
    if isinstance(raw_exam, dict):
        base["exam"]["passed"] = bool(raw_exam.get("passed", False))
        base["exam"]["completed_at"] = raw_exam.get("completed_at")
        base["exam"]["score"] = raw_exam.get("score")

    raw_modules = raw.get("modules")
    if isinstance(raw_modules, dict):
        for mod_id, default_entry in base["modules"].items():
            incoming = raw_modules.get(mod_id)
            if not isinstance(incoming, dict):
                continue
            default_entry["level"] = _clamp_level(incoming.get("level", 0))
            checks = incoming.get("checks")
            default_entry["checks"] = [str(c) for c in checks] if isinstance(checks, list) else []
            default_entry["lab_passed"] = bool(incoming.get("lab_passed", False))
            last_rev = incoming.get("last_reviewed")
            default_entry["last_reviewed"] = str(last_rev) if last_rev else None
            next_rev = incoming.get("next_review")
            default_entry["next_review"] = str(next_rev) if next_rev else None
            evidence = incoming.get("evidence")
            default_entry["evidence"] = [str(e) for e in evidence] if isinstance(evidence, list) else []
            misc = incoming.get("misconceptions")
            default_entry["misconceptions"] = [str(m) for m in misc] if isinstance(misc, list) else []

    return base


def resolve_progress_path(cli_path: str | None = None) -> Path:
    if cli_path:
        return Path(cli_path).expanduser()
    env_path = os.environ.get("TUTOR_PROGRESS", "").strip()
    if env_path:
        return Path(env_path).expanduser()
    return DEFAULT_PROGRESS_PATH


def load_progress(path: Path, curriculum: dict[str, Any]) -> dict[str, Any]:
    if not path.exists():
        return empty_progress(curriculum)
    with path.open("r", encoding="utf-8") as fh:
        parsed = json.load(fh)
    return normalize_progress(parsed, curriculum)


def save_progress_atomic(path: Path, progress: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(progress, indent=2, ensure_ascii=False) + "\n"
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as tmp:
            tmp_path = Path(tmp.name)
            tmp.write(payload)
            tmp.flush()
            os.fsync(tmp.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def resolve_module(curriculum: dict[str, Any], query: str) -> dict[str, Any]:
    q = query.strip()
    modules = curriculum["modules"]
    for mod in modules:
        if mod["id"] == q:
            return mod
    for mod in modules:
        num = mod["num"]
        if q == num or q.lower() == f"m{int(num)}" or q.lower() == f"m{num}":
            return mod
    prefix_matches = [m for m in modules if m["id"].startswith(q)]
    if len(prefix_matches) == 1:
        return prefix_matches[0]
    valid = ", ".join(m["id"] for m in modules)
    raise ValueError(f"Unknown module '{query}'. Valid module IDs: {valid}")


def review_interval_days(level: int) -> int:
    return 21 if level >= 4 else 7


def schedule_review(entry: dict[str, Any], today: date) -> None:
    entry["last_reviewed"] = today.isoformat()
    days = review_interval_days(int(entry.get("level", 0)))
    entry["next_review"] = (today + timedelta(days=days)).isoformat()


def is_due_for_review(entry: dict[str, Any], today: date) -> bool:
    if int(entry.get("level", 0)) < 2:
        return False
    next_rev = entry.get("next_review")
    if not next_rev:
        return False
    return str(next_rev) <= today.isoformat()


def render_ascii_bar(value: int, max_val: int = 5, width: int = 10) -> str:
    if max_val <= 0:
        return LIGHT * width
    clamped = max(0, min(max_val, value))
    # Half-up rounding matches JS Math.round((clamped / max) * width)
    filled = int((clamped / max_val) * width + 0.5)
    filled = max(0, min(width, filled))
    return (FILLED * filled) + (LIGHT * (width - filled))


def overall_stats(curriculum: dict[str, Any], progress: dict[str, Any]) -> dict[str, Any]:
    modules = curriculum["modules"]
    total = sum(int(progress["modules"][m["id"]].get("level", 0)) for m in modules)
    max_score = len(modules) * 5
    pct = int((total / max_score) * 100 + 0.5) if max_score else 0
    target = int(progress.get("target_level") or curriculum.get("target_level", 4))
    focus = next(
        (m for m in modules if int(progress["modules"][m["id"]].get("level", 0)) < target),
        None,
    )
    mastered_count = sum(
        1 for m in modules if int(progress["modules"][m["id"]].get("level", 0)) >= target
    )
    return {
        "total": total,
        "max": max_score,
        "pct": pct,
        "focus": focus,
        "mastered_count": mastered_count,
        "module_count": len(modules),
        "target": target,
    }


def format_ascii_map(curriculum: dict[str, Any], progress: dict[str, Any]) -> str:
    st = overall_stats(curriculum, progress)
    title = curriculum.get("title", "Telephony to SIP PBX")
    header = (
        f"Topic: {title:<35}overall: "
        f"{render_ascii_bar(st['total'], st['max'], 10)} {st['pct']:3d}%"
    )
    rule = "-" * 70
    lines = [header, rule]
    for mod in curriculum["modules"]:
        entry = progress["modules"][mod["id"]]
        lvl = int(entry.get("level", 0))
        bar = render_ascii_bar(lvl, 5, 10)
        tag = ""
        if st["focus"] and st["focus"]["id"] == mod["id"]:
            tag = " <- current focus"
        elif lvl >= 5:
            tag = " * mastery"
        elif lvl >= st["target"]:
            tag = " * independent"
        lines.append(f"{mod['num']}. {mod['short_title']:<24} [{bar}] {lvl}/5{tag}")
    lines.append(rule)
    lines.append("0 unaware · 1 heard · 2 follow · 3 with help · 4 independent · 5 teach")
    return "\n".join(lines)


def build_handoff(curriculum: dict[str, Any], progress: dict[str, Any]) -> str:
    """Emit the exact `resume from:` block compatible with site/tutor.html."""
    st = overall_stats(curriculum, progress)
    weak_lines: list[str] = []
    for mod in curriculum["modules"]:
        entry = progress["modules"][mod["id"]]
        lvl = int(entry.get("level", 0))
        if lvl < st["target"]:
            recent_misc = entry.get("misconceptions", [])[-2:]
            misc_str = "; ".join(recent_misc) if recent_misc else "none recorded"
            weak_lines.append(
                f"- {mod['num']} {mod['short_title']} ({lvl}/5): misconceptions = {misc_str}"
            )
    if not weak_lines:
        weak_lines.append(
            "- All modules at or above target level; ready for Level 5 adversarial drills or Final Exam."
        )

    diag_str = "yes" if progress.get("diagnostic_done") else "no"
    exam_str = "yes" if progress.get("exam", {}).get("passed") else "no"
    return "\n".join(
        [
            "resume from:",
            format_ascii_map(curriculum, progress),
            "",
            f"Target level: {st['target']}/5 | Diagnostic complete: {diag_str} | Final exam passed: {exam_str}",
            "Focus & notes:",
            *weak_lines,
            "",
            "Rules: strict Socratic tutor (one question at a time, no hints after the question mark, narrowing contradiction probes on wrong answers, devil's advocate on right answers).",
        ]
    )


def due_review_modules(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    today: date,
) -> list[dict[str, Any]]:
    due: list[tuple[str, str, int, dict[str, Any]]] = []
    for idx, mod in enumerate(curriculum["modules"]):
        entry = progress["modules"][mod["id"]]
        if is_due_for_review(entry, today):
            due.append(
                (
                    str(entry.get("next_review") or ""),
                    str(entry.get("last_reviewed") or ""),
                    idx,
                    mod,
                )
            )
    due.sort(key=lambda item: (item[0], item[1], item[2]))
    return [item[3] for item in due]


def pick_review_module(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    today: date,
) -> tuple[dict[str, Any] | None, bool]:
    """Return (oldest due/reviewed module with level >= 2, is_due)."""
    due = due_review_modules(curriculum, progress, today)
    if due:
        return due[0], True

    candidates: list[tuple[str, str, int, dict[str, Any]]] = []
    for idx, mod in enumerate(curriculum["modules"]):
        entry = progress["modules"][mod["id"]]
        if int(entry.get("level", 0)) >= 2:
            candidates.append(
                (
                    str(entry.get("last_reviewed") or ""),
                    str(entry.get("next_review") or ""),
                    idx,
                    mod,
                )
            )
    if not candidates:
        return None, False
    candidates.sort(key=lambda item: (item[0], item[1], item[2]))
    return candidates[0][3], False


def log_module_progress(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    module_id: str,
    level: int,
    evidence: str,
    *,
    lab_passed: bool = False,
    misconceptions: list[str] | None = None,
    checks: list[str] | None = None,
    diagnostic_done: bool = False,
    today: date | None = None,
) -> dict[str, Any]:
    if not (0 <= level <= 5):
        raise ValueError(f"Level must be between 0 and 5, got {level}")
    ev_clean = evidence.strip()
    if not ev_clean:
        raise ValueError("--evidence must be a non-empty description of demonstrated work")

    mod = resolve_module(curriculum, module_id)
    now = today or date.today()
    entry = progress["modules"][mod["id"]]
    entry["level"] = level
    if lab_passed:
        entry["lab_passed"] = True

    dated_ev = f"{now.isoformat()}: {ev_clean}"
    if dated_ev not in entry["evidence"]:
        entry["evidence"].append(dated_ev)

    for item in misconceptions or []:
        note = item.strip()
        if note and note not in entry["misconceptions"]:
            entry["misconceptions"].append(note)
            if len(entry["misconceptions"]) > 8:
                entry["misconceptions"] = entry["misconceptions"][-8:]

    for chk in checks or []:
        chk_clean = chk.strip()
        if chk_clean and chk_clean not in entry["checks"]:
            entry["checks"].append(chk_clean)

    if diagnostic_done:
        progress["diagnostic_done"] = True

    schedule_review(entry, now)
    return mod


def record_review_miss(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    module_id: str,
    *,
    today: date | None = None,
) -> tuple[dict[str, Any], int, int]:
    mod = resolve_module(curriculum, module_id)
    now = today or date.today()
    entry = progress["modules"][mod["id"]]
    prev = int(entry.get("level", 0))
    new_level = max(0, prev - 1)
    entry["level"] = new_level
    note = f"{now.isoformat()}: Missed spaced review — level lowered {prev} -> {new_level}"
    if note not in entry["misconceptions"]:
        entry["misconceptions"].append(note)
        if len(entry["misconceptions"]) > 8:
            entry["misconceptions"] = entry["misconceptions"][-8:]
    schedule_review(entry, now)
    return mod, prev, new_level


def record_review_pass(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    module_id: str,
    *,
    today: date | None = None,
) -> dict[str, Any]:
    mod = resolve_module(curriculum, module_id)
    now = today or date.today()
    entry = progress["modules"][mod["id"]]
    note = f"{now.isoformat()}: Passed unprompted spaced review"
    if note not in entry["evidence"]:
        entry["evidence"].append(note)
    schedule_review(entry, now)
    return mod


def build_session_prompt(
    curriculum: dict[str, Any],
    progress: dict[str, Any],
    progress_path: Path,
    *,
    module_query: str | None = None,
    exam_mode: bool = False,
    today: date | None = None,
) -> str:
    now = today or date.today()
    skill_text = SKILL_PATH.read_text(encoding="utf-8").strip()
    ascii_map = format_ascii_map(curriculum, progress)
    st = overall_stats(curriculum, progress)

    if exam_mode or (module_query is None and st["focus"] is None):
        examiner_text = (PROMPTS_DIR / "examiner.md").read_text(encoding="utf-8").strip()
        return "\n\n".join(
            [
                skill_text,
                "---",
                examiner_text,
                "---",
                "## Current Learner Skill Map",
                f"```text\n{ascii_map}\n```",
                f"Progress file: `{progress_path}`",
            ]
        )

    mod = resolve_module(curriculum, module_query) if module_query else st["focus"]
    assert mod is not None
    entry = progress["modules"][mod["id"]]
    due = due_review_modules(curriculum, progress, now)
    due_str = (
        ", ".join(f"{m['id']} (due {progress['modules'][m['id']]['next_review']})" for m in due)
        if due
        else "none"
    )

    evidence = entry.get("evidence", [])
    evidence_block = "\n".join(f"  - {e}" for e in evidence) if evidence else "  - none recorded yet"
    misc = entry.get("misconceptions", [])
    misc_block = "\n".join(f"  - {m}" for m in misc) if misc else "  - none recorded"

    ref_lines: list[str] = []
    for idx, chk in enumerate(mod.get("checks", []), start=1):
        ref_lines.append(f"{idx}. **{chk['title']}** (`{chk['id']}`, kind=`{chk['kind']}`)")
        ref_lines.append(f"   - Question: {chk['prompt']}")
        for p_idx, probe in enumerate(chk.get("probes", []), start=1):
            ref_lines.append(f"   - Probe {p_idx}: {probe}")
        ref_lines.append(f"   - Expected mechanism: {chk['reveal']}")

    extra_labs = mod.get("extra_labs") or []
    extra_labs_note = f" (also see: {', '.join(extra_labs)})" if extra_labs else ""

    session_template = (PROMPTS_DIR / "session.md").read_text(encoding="utf-8").strip()
    rendered_session = session_template.format(
        module_id=mod["id"],
        module_num=mod["num"],
        module_title=mod["title"],
        module_act=mod["act"],
        current_level=entry["level"],
        target_level=st["target"],
        lab_passed="yes" if entry["lab_passed"] else "no",
        module_summary=mod["summary"],
        module_rfcs=", ".join(mod["rfcs"]),
        site_page=mod["site_page"],
        lab_challenge=mod["lab_challenge"],
        python_lab=mod["python_lab"],
        lab_cmd=mod["lab_cmd"],
        extra_labs_note=extra_labs_note,
        done_when=mod["done_when"],
        passed_checks=", ".join(entry["checks"]) if entry["checks"] else "none",
        evidence_block=evidence_block,
        misconceptions_block=misc_block,
        reference_checks_block="\n".join(ref_lines),
        ascii_map=ascii_map,
        diagnostic_done="yes" if progress.get("diagnostic_done") else "no",
        due_reviews=due_str,
        progress_path=str(progress_path),
    )

    return "\n\n".join([skill_text, "---", rendered_session])


def cmd_status(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    today = date.today()
    st = overall_stats(curriculum, progress)
    print(format_ascii_map(curriculum, progress))
    diag = "done" if progress.get("diagnostic_done") else "pending"
    exam = (
        f"passed ({progress['exam'].get('score') or 'ok'})"
        if progress.get("exam", {}).get("passed")
        else "pending"
    )
    print(
        f"\nMastered: {st['mastered_count']}/{st['module_count']} modules at >= {st['target']}/5"
        f" | Diagnostic: {diag} | Final exam: {exam}"
    )
    due = due_review_modules(curriculum, progress, today)
    if due:
        due_ids = ", ".join(m["id"] for m in due)
        print(f"Reviews due ({len(due)}): {due_ids}  -> run `python3 tutor/tutor.py review`")
    print(f"Progress file: {progress_path}")
    return 0


def cmd_next(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    st = overall_stats(curriculum, progress)
    focus = st["focus"]
    if focus is None:
        print(
            f"All {st['module_count']} modules are at or above target level ({st['target']}/5)!"
        )
        if not progress.get("exam", {}).get("passed"):
            print("Next milestone: Final Mixed Assessment & 2 a.m. Production Incident")
            print("  Browser workbench : site/tutor.html#exam (via `make serve`)")
            print("  Examiner prompt   : tutor/prompts/examiner.md")
            print("  Start exam drill  : python3 tutor/tutor.py session --exam --dry-run")
        else:
            print("Final exam already passed. Keep skills sharp with `python3 tutor/tutor.py review` or aim for 5/5 mastery.")
        return 0

    entry = progress["modules"][focus["id"]]
    lvl = int(entry.get("level", 0))
    label = LEVEL_LABELS[lvl]
    extra = focus.get("extra_labs") or []
    extra_str = f" (also: {', '.join(extra)})" if extra else ""
    print(f"Next module : {focus['num']} — {focus['title']} ({focus['id']})")
    print(f"Act         : {focus['act']}")
    print(f"Progress    : {lvl}/5 ({label}) -> target {st['target']}/5 | Lab passed: {'yes' if entry['lab_passed'] else 'no'}")
    print(f"Summary     : {focus['summary']}")
    print(f"HTML page   : {focus['site_page']}  (http://127.0.0.1:4174/{focus['href']})")
    print(f"Browser lab : {focus['lab_challenge']}")
    print(f"Python lab  : {focus['python_lab']}  -> `{focus['lab_cmd']}`{extra_str}")
    print(f"Primary RFC : {', '.join(focus['rfcs'])}")
    print(f"Done when   : {focus['done_when']}")
    if entry.get("misconceptions"):
        print("Watch out   : " + "; ".join(entry["misconceptions"][-2:]))
    print(f"\nStart live session : python3 tutor/tutor.py session {focus['id']}")
    print(f"Preview prompt     : python3 tutor/tutor.py session {focus['id']} --dry-run")
    if not progress.get("diagnostic_done"):
        print("First time here?   : python3 tutor/tutor.py diagnostic")
    return 0


def cmd_diagnostic(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    text = (PROMPTS_DIR / "diagnostic.md").read_text(encoding="utf-8")
    print(text.rstrip())
    return 0


def cmd_session(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    try:
        prompt = build_session_prompt(
            curriculum,
            progress,
            progress_path,
            module_query=args.module_id,
            exam_mode=args.exam,
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.dry_run or args.agent == "none":
        print(prompt)
        return 0

    agy_bin = shutil.which("agy")
    if not agy_bin:
        print(
            "Error: `agy` executable not found in PATH. Re-run with `--dry-run` or `--agent none` to print the prompt.",
            file=sys.stderr,
        )
        return 1

    result = subprocess.run([agy_bin, "-i", prompt], check=False)
    return int(result.returncode)


def cmd_log(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    try:
        mod = log_module_progress(
            curriculum,
            progress,
            args.module_id,
            args.level,
            args.evidence,
            lab_passed=args.lab_passed,
            misconceptions=args.misconception,
            checks=args.check,
            diagnostic_done=args.diagnostic_done,
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    save_progress_atomic(progress_path, progress)
    entry = progress["modules"][mod["id"]]
    print(
        f"Logged {mod['id']} -> {entry['level']}/5 ({LEVEL_LABELS[entry['level']]})"
        f" | lab_passed={entry['lab_passed']} | next_review={entry['next_review']}"
    )
    print()
    print(format_ascii_map(curriculum, progress))
    return 0


def cmd_review(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    today = date.today()

    if args.miss and args.passed:
        print("Error: use either --miss or --pass, not both.", file=sys.stderr)
        return 1

    if args.miss:
        try:
            mod, prev, new_lvl = record_review_miss(curriculum, progress, args.miss, today=today)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        save_progress_atomic(progress_path, progress)
        entry = progress["modules"][mod["id"]]
        print(
            f"Recorded review MISS for {mod['id']}: level lowered {prev}/5 -> {new_lvl}/5"
            f" | next_review={entry['next_review']}"
        )
        print()
        print(format_ascii_map(curriculum, progress))
        return 0

    if args.passed:
        try:
            mod = record_review_pass(curriculum, progress, args.passed, today=today)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        save_progress_atomic(progress_path, progress)
        entry = progress["modules"][mod["id"]]
        print(
            f"Recorded review PASS for {mod['id']} ({entry['level']}/5)"
            f" | next_review={entry['next_review']}"
        )
        return 0

    if args.module:
        try:
            mod = resolve_module(curriculum, args.module)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        entry = progress["modules"][mod["id"]]
        is_due = is_due_for_review(entry, today)
    else:
        mod, is_due = pick_review_module(curriculum, progress, today)
        if mod is None:
            print("No modules are eligible for spaced review yet (need at least one module at Level >= 2).")
            print("Run `python3 tutor/tutor.py next` or `python3 tutor/tutor.py diagnostic` to get started.")
            return 0
        entry = progress["modules"][mod["id"]]

    review = mod["spaced_review"]
    status_label = f"DUE ({entry.get('next_review')})" if is_due else f"scheduled {entry.get('next_review') or 'unscheduled'} (early cold check)"
    print(f"# Unprompted Spaced Review — {mod['num']} {mod['title']} ({mod['id']})")
    print(f"Current level : {entry['level']}/5 ({LEVEL_LABELS[entry['level']]})")
    print(f"Last reviewed : {entry.get('last_reviewed') or 'never'} | Status: {status_label}")
    print(f"Primary RFCs  : {', '.join(mod['rfcs'])}")
    print()
    print("Closed-book question (answer from memory before opening notes):")
    print(f"  {review['prompt']}")
    print()
    print("Record the honest result after checking against primary sources:")
    print(f"  If solid : python3 tutor/tutor.py review --pass {mod['id']}")
    print(f"  If missed: python3 tutor/tutor.py review --miss {mod['id']}   (lowers level by 1)")
    return 0


def cmd_handoff(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    progress = load_progress(progress_path, curriculum)
    print(build_handoff(curriculum, progress))
    return 0


def cmd_reset(args: argparse.Namespace, curriculum: dict[str, Any], progress_path: Path) -> int:
    if not args.yes:
        print(
            "Refusing to wipe progress without `--yes`. Run `python3 tutor/tutor.py reset --yes` to confirm.",
            file=sys.stderr,
        )
        return 1
    fresh = empty_progress(curriculum)
    save_progress_atomic(progress_path, fresh)
    print(f"Reset progress to clean Level 0 at {progress_path}.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument(
        "--progress",
        dest="progress_sub",
        default=argparse.SUPPRESS,
        metavar="PATH",
        help="Path to progress.json (overrides TUTOR_PROGRESS and default tutor/progress.json)",
    )

    parser = argparse.ArgumentParser(
        prog="tutor.py",
        description="Zero-dependency Socratic Tutor CLI for Telephony to SIP PBX.",
    )
    parser.add_argument(
        "--progress",
        dest="progress",
        default=None,
        metavar="PATH",
        help="Path to progress.json (overrides TUTOR_PROGRESS and default tutor/progress.json)",
    )

    sub = parser.add_subparsers(dest="command", required=True)

    p_status = sub.add_parser("status", parents=[common], help="Render the ASCII 0-5 skill map")
    p_status.set_defaults(func=cmd_status)

    p_next = sub.add_parser("next", parents=[common], help="Show the next module below target level")
    p_next.set_defaults(func=cmd_next)

    p_diag = sub.add_parser("diagnostic", parents=[common], help="Print the 6-question placement diagnostic")
    p_diag.set_defaults(func=cmd_diagnostic)

    p_sess = sub.add_parser("session", parents=[common], help="Build or launch a live Socratic session")
    p_sess.add_argument("module_id", nargs="?", default=None, help="Optional module ID (defaults to focus module)")
    p_sess.add_argument("--dry-run", action="store_true", help="Print assembled prompt instead of launching agent")
    p_sess.add_argument(
        "--agent",
        choices=("agy", "none"),
        default="agy",
        help="Agent runner to launch (`agy` runs `agy -i`, `none` prints prompt)",
    )
    p_sess.add_argument("--exam", action="store_true", help="Run the Final Mixed Examiner prompt")
    p_sess.set_defaults(func=cmd_session)

    p_log = sub.add_parser("log", parents=[common], help="Log verified mastery level (0-5) for a module")
    p_log.add_argument("module_id", help="Canonical module ID (e.g. m1-sip-signaling)")
    p_log.add_argument("level", type=int, help="Verified level from 0 to 5")
    p_log.add_argument("--evidence", required=True, help="Concise description of demonstrated proof")
    p_log.add_argument("--lab-passed", action="store_true", help="Mark the module's lab verification as passed")
    p_log.add_argument(
        "--misconception",
        action="append",
        default=[],
        help="Record a specific misconception observed (repeatable)",
    )
    p_log.add_argument(
        "--check",
        action="append",
        default=[],
        help="Record a passed check ID such as m1-predict (repeatable)",
    )
    p_log.add_argument(
        "--diagnostic-done",
        action="store_true",
        help="Mark initial diagnostic placement as complete",
    )
    p_log.set_defaults(func=cmd_log)

    p_rev = sub.add_parser("review", parents=[common], help="Pick oldest due/reviewed module (level >= 2) or log review outcome")
    p_rev.add_argument("--miss", metavar="MODULE_ID", default=None, help="Honestly lower MODULE_ID level by 1 after a missed review")
    p_rev.add_argument("--pass", dest="passed", metavar="MODULE_ID", default=None, help="Record a passed spaced review for MODULE_ID")
    p_rev.add_argument("--module", metavar="MODULE_ID", default=None, help="Emit cold-recall review for a specific module")
    p_rev.set_defaults(func=cmd_review)

    p_handoff = sub.add_parser("handoff", parents=[common], help="Print `resume from:` block compatible with site/tutor.html")
    p_handoff.set_defaults(func=cmd_handoff)

    p_reset = sub.add_parser("reset", parents=[common], help="Reset progress file back to clean Level 0")
    p_reset.add_argument("--yes", action="store_true", help="Required safety confirmation to wipe progress")
    p_reset.set_defaults(func=cmd_reset)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    curriculum = load_curriculum()
    cli_progress = getattr(args, "progress_sub", None) or args.progress
    progress_path = resolve_progress_path(cli_progress)
    return int(args.func(args, curriculum, progress_path))


if __name__ == "__main__":
    raise SystemExit(main())

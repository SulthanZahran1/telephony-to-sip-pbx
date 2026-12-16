#!/usr/bin/env python3
"""Zero-dependency static Visual-Explainer & Curriculum linter for site/.

Enforces:
1. Required pages exist (`site/index.html`, `site/tutor.html`, all 8 module HTMLs
   declared in `tutor/curriculum.json`) and parse cleanly with balanced tags.
2. Every local `href` and `src` resolves to an existing file on disk.
3. Every `<figure class="ve-figure">` includes a `<figcaption>` with non-empty text.
4. Every `<svg>` declares a non-empty `viewBox` and `role="img"` or `aria-label`.
5. Every module page mounts its matching `data-socratic-module="mX-..."` ID.
6. Anti-slop guards across `site/css/` and `site/**/*.html`: no `backdrop-filter`,
   no `linear-gradient`, and no raw Unicode emojis in UI labels.
7. Clean per-file PASS/FAIL summary with non-zero exit on any error.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SITE_DIR = REPO_ROOT / "site"
DEFAULT_CURRICULUM = REPO_ROOT / "tutor" / "curriculum.json"

VOID_HTML_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)

IGNORED_URL_PREFIXES = (
    "#",
    "http://",
    "https://",
    "//",
    "mailto:",
    "data:",
    "javascript:",
    "tel:",
)

CSS_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
CSS_HASH_COMMENT_LINE_RE = re.compile(r"^\s*#.*$", re.MULTILINE)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)

FORBIDDEN_CSS_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("backdrop-filter", re.compile(r"(?i)(?:-webkit-)?backdrop-filter\s*:")),
    ("linear-gradient", re.compile(r"(?i)\blinear-gradient\s*\(")),
)

# Catches raw Unicode emoji characters while permitting Paper-register
# monochrome geometric chips (● ▲ ✕ ◆), ASCII skill bars (█ ░), arrows, and math.
EMOJI_RE = re.compile(
    "["
    "\U0001F000-\U0001FAFF"
    "\u231A-\u231B"
    "\u23E9-\u23F3"
    "\u23F8-\u23FA"
    "\u2600-\u26FF"
    "\u2702-\u2705"
    "\u2708-\u270D"
    "\u2728"
    "\u274C\u274E"
    "\u2753-\u2755\u2757"
    "\u2764"
    "\u2795-\u2797"
    "\u2B50\u2B55"
    "\uFE0F"
    "]"
)


def strip_css_comments(css_text: str) -> str:
    """Replace CSS block comments with line-preserving spaces so line numbers stay exact."""
    def _preserve_newlines(match: re.Match[str]) -> str:
        return "\n" * match.group(0).count("\n")

    return CSS_BLOCK_COMMENT_RE.sub(_preserve_newlines, css_text)


def strip_html_comments(html_text: str) -> str:
    def _preserve_newlines(match: re.Match[str]) -> str:
        return "\n" * match.group(0).count("\n")

    return HTML_COMMENT_RE.sub(_preserve_newlines, html_text)


def scan_css_antislop(css_text: str, *, line_offset: int = 1, context: str = "") -> list[str]:
    errors: list[str] = []
    cleaned = strip_css_comments(css_text)
    prefix = f" ({context})" if context else ""
    for rel_idx, line in enumerate(cleaned.splitlines()):
        lineno = line_offset + rel_idx
        if re.match(r"^\s*#\s", line):
            errors.append(
                f"line {lineno}: invalid shell-style `# ` comment in CSS (use `/* ... */`){prefix}"
            )
        for label, pattern in FORBIDDEN_CSS_PATTERNS:
            if pattern.search(line):
                errors.append(f"line {lineno}: forbidden visual-explainer anti-slop `{label}`{prefix}")
        match = EMOJI_RE.search(line)
        if match:
            ch = match.group(0)
            errors.append(
                f"line {lineno}: forbidden raw Unicode emoji U+{ord(ch):04X} ({ch!r}){prefix}"
            )
    return errors


@dataclass
class _FigureFrame:
    line: int
    is_ve_figure: bool
    has_figcaption: bool = False
    figcaption_chunks: list[str] = field(default_factory=list)


class SiteHTMLValidator(HTMLParser):
    def __init__(self, html_path: Path, site_dir: Path) -> None:
        super().__init__(convert_charrefs=True)
        self.html_path = html_path
        self.site_dir = site_dir
        self.errors: list[str] = []
        self.tag_stack: list[tuple[str, int]] = []
        self.figure_stack: list[_FigureFrame] = []
        self.figcaption_depth = 0
        self.in_style = False
        self.style_start_line = 1
        self.style_chunks: list[str] = []
        self.socratic_mounts: list[tuple[str, int]] = []

    def _inspect_tag(self, tag: str, attrs_list: list[tuple[str, str | None]], *, self_closing: bool) -> None:
        line, _ = self.getpos()
        attrs = {k.lower(): (v if v is not None else "") for k, v in attrs_list}

        # 1. Local href / src resolution
        for attr_name in ("href", "src"):
            if attr_name in attrs:
                self._check_local_url(attr_name, attrs[attr_name], line)

        # 2. Inline style anti-slop check
        if "style" in attrs and attrs["style"].strip():
            inline_css = attrs["style"]
            for label, pattern in FORBIDDEN_CSS_PATTERNS:
                if pattern.search(inline_css):
                    self.errors.append(
                        f"line {line}: forbidden `{label}` in inline style on <{tag}>"
                    )

        # 3. Socratic module mount tracking
        if "data-socratic-module" in attrs:
            self.socratic_mounts.append((attrs["data-socratic-module"].strip(), line))

        # 4. SVG viewBox + accessibility attributes
        if tag == "svg":
            viewbox = attrs.get("viewbox", "").strip()
            if not viewbox:
                self.errors.append(f"line {line}: <svg> is missing a non-empty viewBox attribute")
            role = attrs.get("role", "").strip().lower()
            aria_label = attrs.get("aria-label", "").strip()
            if role != "img" and not aria_label:
                self.errors.append(
                    f"line {line}: <svg> must specify role=\"img\" or a non-empty aria-label"
                )

        # 5. Figure / figcaption tracking
        if tag == "figure":
            classes = set(attrs.get("class", "").split())
            is_ve = "ve-figure" in classes
            if self_closing:
                if is_ve:
                    self.errors.append(
                        f"line {line}: self-closing <figure class=\"ve-figure\"> has no <figcaption>"
                    )
            else:
                self.figure_stack.append(_FigureFrame(line=line, is_ve_figure=is_ve))
        elif tag == "figcaption":
            if self.figure_stack:
                self.figure_stack[-1].has_figcaption = True
            if not self_closing:
                self.figcaption_depth += 1

    def _check_local_url(self, attr_name: str, raw_url: str, line: int) -> None:
        url = raw_url.strip()
        if not url:
            return
        lower = url.lower()
        if any(lower.startswith(prefix) for prefix in IGNORED_URL_PREFIXES):
            return
        # Strip fragment (#...) and query (?...) before checking file on disk
        path_part = url.split("#", 1)[0].split("?", 1)[0].strip()
        if not path_part:
            return
        decoded = unquote(path_part)
        if decoded.startswith("/"):
            target = (self.site_dir / decoded.lstrip("/")).resolve()
        else:
            target = (self.html_path.parent / decoded).resolve()
        if not target.exists():
            self.errors.append(
                f"line {line}: broken local {attr_name}=\"{raw_url}\" (not found: {target})"
            )

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        line, _ = self.getpos()
        is_void = tag_l in VOID_HTML_TAGS
        self._inspect_tag(tag_l, attrs, self_closing=is_void)
        if not is_void:
            self.tag_stack.append((tag_l, line))
            if tag_l == "style":
                self.in_style = True
                self.style_start_line = line
                self.style_chunks = []

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._inspect_tag(tag.lower(), attrs, self_closing=True)

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        line, _ = self.getpos()
        if tag_l in VOID_HTML_TAGS:
            return

        if tag_l == "style" and self.in_style:
            css_body = "".join(self.style_chunks)
            self.errors.extend(
                scan_css_antislop(css_body, line_offset=self.style_start_line, context="inline <style>")
            )
            self.in_style = False
            self.style_chunks = []

        if tag_l == "figcaption" and self.figcaption_depth > 0:
            self.figcaption_depth -= 1
        elif tag_l == "figure" and self.figure_stack:
            frame = self.figure_stack.pop()
            if frame.is_ve_figure:
                if not frame.has_figcaption:
                    self.errors.append(
                        f"line {frame.line}: <figure class=\"ve-figure\"> is missing a <figcaption>"
                    )
                elif not "".join(frame.figcaption_chunks).strip():
                    self.errors.append(
                        f"line {frame.line}: <figure class=\"ve-figure\"> has an empty <figcaption>"
                    )

        if not self.tag_stack:
            self.errors.append(f"line {line}: unexpected closing tag </{tag_l}> with no open element")
            return

        top_tag, top_line = self.tag_stack[-1]
        if top_tag == tag_l:
            self.tag_stack.pop()
            return

        # Attempt clean stack recovery if an intermediate tag was left unclosed
        for idx in range(len(self.tag_stack) - 1, -1, -1):
            if self.tag_stack[idx][0] == tag_l:
                unclosed = self.tag_stack[idx + 1 :]
                for u_tag, u_line in reversed(unclosed):
                    self.errors.append(
                        f"line {u_line}: unclosed <{u_tag}> before </{tag_l}> at line {line}"
                    )
                del self.tag_stack[idx:]
                return

        self.errors.append(
            f"line {line}: mismatched closing tag </{tag_l}> (currently open: <{top_tag}> from line {top_line})"
        )

    def handle_data(self, data: str) -> None:
        if self.in_style:
            self.style_chunks.append(data)
        if self.figcaption_depth > 0 and self.figure_stack:
            self.figure_stack[-1].figcaption_chunks.append(data)

    def finalize(self) -> None:
        for tag, line in reversed(self.tag_stack):
            self.errors.append(f"line {line}: unclosed <{tag}> at end of file")
        for frame in reversed(self.figure_stack):
            if frame.is_ve_figure:
                self.errors.append(f"line {frame.line}: unclosed <figure class=\"ve-figure\">")


def load_curriculum_modules(curriculum_path: Path) -> list[dict[str, str]]:
    with curriculum_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    modules = data.get("modules")
    if not isinstance(modules, list) or not modules:
        raise ValueError(f"No modules found in {curriculum_path}")
    return modules


def lint_html_file(
    html_path: Path,
    site_dir: Path,
    expected_module_id: str | None,
    valid_module_ids: set[str],
) -> list[str]:
    if not html_path.exists():
        return [f"missing required file: {html_path}"]

    raw_text = html_path.read_text(encoding="utf-8")
    validator = SiteHTMLValidator(html_path, site_dir)
    validator.feed(raw_text)
    validator.close()
    validator.finalize()

    errors = list(validator.errors)

    # Check raw Unicode emojis across HTML markup/labels (outside HTML comments)
    stripped = strip_html_comments(raw_text)
    for lineno, line in enumerate(stripped.splitlines(), start=1):
        match = EMOJI_RE.search(line)
        if match:
            ch = match.group(0)
            errors.append(f"line {lineno}: forbidden raw Unicode emoji U+{ord(ch):04X} ({ch!r})")

    # Verify data-socratic-module mounts
    found_ids = [mid for mid, _ in validator.socratic_mounts]
    for mid, lineno in validator.socratic_mounts:
        if mid not in valid_module_ids:
            errors.append(
                f"line {lineno}: unknown data-socratic-module=\"{mid}\" not in curriculum.json"
            )

    if expected_module_id is not None and expected_module_id not in found_ids:
        errors.append(
            f"missing required data-socratic-module=\"{expected_module_id}\" mount"
        )

    return errors


def lint_css_file(css_path: Path) -> list[str]:
    if not css_path.exists():
        return [f"missing CSS file: {css_path}"]
    text = css_path.read_text(encoding="utf-8")
    return scan_css_antislop(text, line_offset=1)


def lint_site(site_dir: Path = DEFAULT_SITE_DIR, curriculum_path: Path = DEFAULT_CURRICULUM) -> list[tuple[str, list[str]]]:
    """Run all site quality gates and return [(display_path, errors), ...]."""
    site_dir = site_dir.resolve()
    modules = load_curriculum_modules(curriculum_path)
    valid_module_ids = {m["id"] for m in modules}

    expected_module_by_path: dict[Path, str] = {}
    required_htmls: list[Path] = [
        (site_dir / "index.html").resolve(),
        (site_dir / "tutor.html").resolve(),
    ]
    for mod in modules:
        mod_path = (site_dir / mod["href"]).resolve()
        required_htmls.append(mod_path)
        expected_module_by_path[mod_path] = mod["id"]

    results: list[tuple[str, list[str]]] = []

    # 1. CSS files in site/css/
    css_dir = site_dir / "css"
    if css_dir.exists():
        for css_file in sorted(css_dir.rglob("*.css")):
            rel = _display_rel(css_file, site_dir)
            results.append((rel, lint_css_file(css_file)))

    # 2. All required HTML files + any additional discovered HTML files under site/
    discovered_htmls: list[Path] = []
    if site_dir.exists():
        discovered_htmls = [p.resolve() for p in sorted(site_dir.rglob("*.html"))]

    ordered_htmls: list[Path] = []
    seen: set[Path] = set()
    for p in required_htmls + discovered_htmls:
        if p not in seen:
            seen.add(p)
            ordered_htmls.append(p)

    for html_file in ordered_htmls:
        rel = _display_rel(html_file, site_dir)
        expected_id = expected_module_by_path.get(html_file)
        errors = lint_html_file(html_file, site_dir, expected_id, valid_module_ids)
        results.append((rel, errors))

    return results


def _display_rel(path: Path, site_dir: Path) -> str:
    try:
        return f"site/{path.relative_to(site_dir).as_posix()}"
    except ValueError:
        return str(path)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Static Visual-Explainer & Curriculum linter for site/."
    )
    parser.add_argument(
        "--site-dir",
        type=Path,
        default=DEFAULT_SITE_DIR,
        help="Path to static site directory (default: site/)",
    )
    parser.add_argument(
        "--curriculum",
        type=Path,
        default=DEFAULT_CURRICULUM,
        help="Path to tutor/curriculum.json",
    )
    args = parser.parse_args(argv)

    try:
        results = lint_site(args.site_dir, args.curriculum)
    except Exception as exc:
        print(f"FAIL  linter configuration error: {exc}", file=sys.stderr)
        return 1

    passed = 0
    failed = 0
    for rel_path, errors in results:
        if not errors:
            passed += 1
            print(f"PASS  {rel_path}")
        else:
            failed += 1
            print(f"FAIL  {rel_path}")
            for err in errors:
                print(f"      - {err}")

    total = passed + failed
    print(f"\nSummary: {passed} passed, {failed} failed ({total} files checked)")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())

"""Shared Markdown helpers for the FDE project commands."""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit


ID_RE = re.compile(r"(?<![A-Za-z0-9_])([QD][0-9]+)(?![A-Za-z0-9_])")
HEADING_RE = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$")
DEFINITION_RE = re.compile(r"^([QD][0-9]+)(?=$|[\s:：,，.。;；、()（）\-—–])")
LINK_RE = re.compile(r"!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))")
STATUS_HEADINGS = (
    "現在のフェーズ",
    "ネクストアクション",
    "ブロッカー",
    "顧客への確認事項",
)


def is_within(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def relative_path(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def visible_lines(text: str) -> list[str]:
    """Return lines with fenced and inline code masked, preserving line numbers."""
    result: list[str] = []
    fence_char: str | None = None
    fence_size = 0

    for line in text.splitlines():
        fence_match = re.match(r"^\s*(`{3,}|~{3,})", line)
        if fence_char is not None:
            if fence_match:
                marker = fence_match.group(1)
                if marker[0] == fence_char and len(marker) >= fence_size:
                    fence_char = None
                    fence_size = 0
            result.append("")
            continue

        if fence_match:
            marker = fence_match.group(1)
            fence_char = marker[0]
            fence_size = len(marker)
            result.append("")
            continue

        result.append(re.sub(r"(`+).*?\1", "", line))

    return result


def headings(lines: list[str]) -> list[tuple[int, int, str]]:
    found: list[tuple[int, int, str]] = []
    for index, line in enumerate(lines):
        match = HEADING_RE.match(line)
        if match:
            found.append((index, len(match.group(1)), match.group(2).strip()))
    return found


def extract_sections(text: str, title: str) -> list[tuple[int, int, list[str]]]:
    raw_lines = text.splitlines()
    parsed_headings = headings(visible_lines(text))
    result: list[tuple[int, int, list[str]]] = []

    for position, (start, depth, heading_title) in enumerate(parsed_headings):
        if heading_title != title:
            continue
        end = len(raw_lines)
        for next_start, next_depth, _ in parsed_headings[position + 1 :]:
            if next_depth <= depth:
                end = next_start
                break
        result.append((start + 1, end, raw_lines[start:end]))

    return result


def markdown_links(lines: list[str], first_line: int = 1) -> list[tuple[int, str]]:
    links: list[tuple[int, str]] = []
    for offset, line in enumerate(visible_lines("\n".join(lines))):
        for match in LINK_RE.finditer(line):
            target = match.group(1) or match.group(2)
            links.append((first_line + offset, target))
    return links


def resolve_markdown_target(source: Path, href: str) -> tuple[Path | None, bool]:
    """Return resolved local target and whether it is inside the case directory."""
    parts = urlsplit(href.strip())
    if parts.scheme or parts.netloc:
        return None, False

    target_text = unquote(parts.path)
    if not target_text:
        return source.resolve(), True

    target = Path(target_text)
    if not target.is_absolute():
        target = source.parent / target
    return target.resolve(), True


def heading_definition_id(title: str) -> str | None:
    match = DEFINITION_RE.match(title)
    return match.group(1) if match else None


def definitions(text: str, source: Path) -> list[dict[str, object]]:
    raw_lines = text.splitlines()
    parsed_headings = headings(visible_lines(text))
    result: list[dict[str, object]] = []

    for position, (start, depth, title) in enumerate(parsed_headings):
        identifier = heading_definition_id(title)
        if identifier is None:
            continue
        end = len(raw_lines)
        for next_start, next_depth, _ in parsed_headings[position + 1 :]:
            if next_depth <= depth:
                end = next_start
                break
        result.append(
            {
                "id": identifier,
                "source": source,
                "start": start + 1,
                "end": end,
                "lines": raw_lines[start:end],
            }
        )

    return result


#!/usr/bin/env python3
"""Check links and Q/D references within one FDE case directory."""

from __future__ import annotations

import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

from fde_common import (
    ID_RE,
    definitions,
    is_within,
    markdown_links,
    relative_path,
    resolve_markdown_target,
    visible_lines,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project_dir", type=Path, help="案件ディレクトリ")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    project_dir = args.project_dir.resolve()
    if not project_dir.is_dir():
        print(f"案件ディレクトリを検査できません: {args.project_dir}", file=sys.stderr)
        return 2

    try:
        markdown_files = sorted(
            path.resolve()
            for path in project_dir.rglob("*.md")
            if path.is_file() and is_within(path.resolve(), project_dir)
        )
    except OSError as error:
        print(f"案件内のMarkdownを列挙できません: {error}", file=sys.stderr)
        return 2

    issues: list[tuple[str, str, int, str]] = []
    global_definitions: set[str] = set()
    references: list[tuple[Path, int, str]] = []
    read_failed = False

    for path in markdown_files:
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as error:
            print(f"{relative_path(path, project_dir)} を読み取れません: {error}", file=sys.stderr)
            read_failed = True
            continue

        visible = visible_lines(text)
        file_definitions = definitions(text, path)
        counts: dict[str, list[int]] = defaultdict(list)
        for definition in file_definitions:
            identifier = str(definition["id"])
            line_number = int(definition["start"])
            counts[identifier].append(line_number)
            global_definitions.add(identifier)

        for identifier, line_numbers in counts.items():
            if len(line_numbers) > 1:
                for duplicate_line in line_numbers[1:]:
                    issues.append(
                        (
                            "重複定義",
                            relative_path(path, project_dir),
                            duplicate_line,
                            identifier,
                        )
                    )

        definition_line_ids = {
            int(item["start"]): str(item["id"]) for item in file_definitions
        }
        for line_number, line in enumerate(visible, start=1):
            content = line
            definition_id = definition_line_ids.get(line_number)
            if definition_id:
                content = re.sub(
                    rf"(?<![A-Za-z0-9_]){re.escape(definition_id)}(?![A-Za-z0-9_])",
                    "",
                    content,
                    count=1,
                )
            for match in ID_RE.finditer(content):
                references.append((path, line_number, match.group(1)))

        for line_number, href in markdown_links(text.splitlines() or [""], 1):
            target, local = resolve_markdown_target(path, href)
            if not local or target is None or not is_within(target, project_dir):
                continue
            if not target.exists():
                issues.append(
                    (
                        "リンク切れ",
                        relative_path(path, project_dir),
                        line_number,
                        href,
                    )
                )

    if read_failed:
        return 2

    for path, line_number, identifier in references:
        if identifier not in global_definitions:
            issues.append(
                (
                    "未解決ID",
                    relative_path(path, project_dir),
                    line_number,
                    identifier,
                )
            )

    if not issues:
        print(f"問題は見つかりませんでした: {project_dir}")
        return 0

    for kind, relative, line_number, target in sorted(issues):
        print(f"{kind}\t{relative}:{line_number}\t{target}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

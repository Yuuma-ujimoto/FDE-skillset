#!/usr/bin/env python3
"""Print the current project state and only its explicitly related evidence."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from fde_common import (
    ID_RE,
    STATUS_HEADINGS,
    definitions,
    extract_sections,
    is_within,
    markdown_links,
    relative_path,
    resolve_markdown_target,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project_dir", type=Path, help="案件ディレクトリ")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    project_dir = args.project_dir.resolve()
    if not project_dir.is_dir():
        print(f"案件ディレクトリを読み取れません: {args.project_dir}", file=sys.stderr)
        return 2

    state_path = project_dir / "project-state.md"
    try:
        state_text = state_path.read_text(encoding="utf-8")
    except OSError as error:
        print(f"project-state.md を読み取れません: {error}", file=sys.stderr)
        return 2
    except UnicodeError as error:
        print(f"project-state.md をUTF-8として読めません: {error}", file=sys.stderr)
        return 2

    identifiers: list[str] = []
    linked_paths: list[tuple[int, str, Path | None, bool]] = []

    print("# 案件状況抜粋")
    print(f"\n案件: {project_dir}")
    print("\n## 現在地の要約")

    for title in STATUS_HEADINGS:
        sections = extract_sections(state_text, title)
        print(f"\n### {title}")
        if not sections:
            print("見出しなし")
            continue

        for start, end, lines in sections:
            print(f"\n出典: {relative_path(state_path, project_dir)}:{start}-{end}")
            print("\n".join(lines))
            for match in ID_RE.finditer("\n".join(lines)):
                identifier = match.group(1)
                if identifier not in identifiers:
                    identifiers.append(identifier)
            for line_number, href in markdown_links(lines, start):
                target, local = resolve_markdown_target(state_path, href)
                linked_paths.append((line_number, href, target, local))

    candidate_paths: dict[Path, list[str]] = {}
    for name in ("03_questions.md", "04_decisions.md"):
        candidate = (project_dir / name).resolve()
        candidate_paths.setdefault(candidate, []).append(f"既定の探索先 {name}")

    broken_links: list[tuple[int, str]] = []
    outside_links: list[tuple[int, str]] = []
    for line_number, href, target, local in linked_paths:
        if not local or target is None:
            continue
        if not is_within(target, project_dir):
            outside_links.append((line_number, href))
            continue
        if target.suffix.lower() != ".md":
            continue
        candidate_paths.setdefault(target, []).append(
            f"project-state.md:{line_number} のリンク {href}"
        )
        if not target.exists():
            broken_links.append((line_number, href))

    if broken_links or outside_links:
        print("\n## 明示されたリンクの確認")
        for line_number, href in broken_links:
            print(f"- 参照切れ: project-state.md:{line_number} → {href}")
        for line_number, href in outside_links:
            print(f"- 案件ディレクトリ外のため未参照: project-state.md:{line_number} → {href}")

    found_definitions: dict[str, list[dict[str, object]]] = {
        identifier: [] for identifier in identifiers
    }
    readable_candidates: list[Path] = []
    read_errors: list[str] = []

    for path in candidate_paths:
        if not is_within(path, project_dir) or not path.exists() or not path.is_file():
            continue
        readable_candidates.append(path)
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as error:
            read_errors.append(f"{relative_path(path, project_dir)}: {error}")
            continue
        for definition in definitions(text, path):
            identifier = str(definition["id"])
            if identifier in found_definitions:
                found_definitions[identifier].append(definition)

    if identifiers:
        print("\n## 関連する質問・判断の記録")
        for identifier in identifiers:
            matches = found_definitions[identifier]
            print(f"\n### {identifier}")
            if not matches:
                locations = ", ".join(
                    relative_path(path, project_dir) for path in candidate_paths
                )
                print(f"定義を特定できません。確認先: {locations or 'なし'}")
                continue
            if len(matches) > 1:
                print("複数の定義候補があります。")
            seen: set[tuple[str, int]] = set()
            for definition in matches:
                source = definition["source"]
                start = int(definition["start"])
                end = int(definition["end"])
                key = (str(source), start)
                if key in seen:
                    continue
                seen.add(key)
                print(f"\n出典: {relative_path(source, project_dir)}:{start}-{end}")
                print("\n".join(definition["lines"]))

    if read_errors:
        print("\n## 読み取れなかった参照先")
        for error in read_errors:
            print(f"- {error}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

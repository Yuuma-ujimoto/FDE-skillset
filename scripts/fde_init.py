#!/usr/bin/env python3
"""Initialize an FDE case directory from the project templates."""

from __future__ import annotations

import argparse
import os
import shutil
import sys
from pathlib import Path


TEMPLATE_NAMES = (
    "project-state.md",
    "01_context.md",
    "02_analysis.md",
    "03_questions.md",
    "04_decisions.md",
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project_dir", type=Path, help="作成する案件ディレクトリ")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    repo_root = Path(__file__).resolve().parent.parent
    templates_dir = (
        repo_root / ".agents/skills/fde-discovery/assets/templates"
    ).resolve()
    destination = args.project_dir.resolve()
    skill_distribution = (repo_root / ".agents/skills").resolve()

    try:
        destination.relative_to(skill_distribution)
    except ValueError:
        pass
    else:
        print(
            "配布用の .agents/skills/ 配下は案件の初期化先にできません。",
            file=sys.stderr,
        )
        return 2

    missing_sources = [
        name for name in TEMPLATE_NAMES if not (templates_dir / name).is_file()
    ]
    if missing_sources:
        print(
            "テンプレートが見つかりません: " + ", ".join(missing_sources),
            file=sys.stderr,
        )
        return 2

    if destination.exists() and not destination.is_dir():
        print(f"初期化先がディレクトリではありません: {destination}", file=sys.stderr)
        return 2

    try:
        destination.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        print(f"初期化先を作成できません: {error}", file=sys.stderr)
        return 2

    created: list[str] = []
    preserved: list[str] = []
    conflicts: list[str] = []

    for name in TEMPLATE_NAMES:
        source = templates_dir / name
        target = destination / name
        if os.path.lexists(target):
            if target.is_file():
                preserved.append(name)
            else:
                conflicts.append(name)
            continue

        try:
            shutil.copyfile(source, target)
            created.append(name)
        except OSError as error:
            try:
                target.unlink(missing_ok=True)
            except OSError:
                pass
            conflicts.append(f"{name}（コピー失敗: {error}）")

    print(f"案件ディレクトリ: {destination}")
    print("作成: " + (", ".join(created) if created else "なし"))
    print("既存のため保持: " + (", ".join(preserved) if preserved else "なし"))
    if conflicts:
        print("作成できなかった項目: " + ", ".join(conflicts), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

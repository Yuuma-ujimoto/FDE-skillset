/** Check links and Q/D references within one FDE case directory. */

import { readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import {
  definitions,
  errorMessage,
  findIdentifiers,
  isWithin,
  markdownLinks,
  readUtf8File,
  relativePath,
  resolveMarkdownTarget,
  resolvePathLikePython,
  visibleLines,
} from "./fde_common.ts";

type Issue = {
  kind: string;
  file: string;
  line: number;
  target: string;
};

function usage(): void {
  console.log("usage: fde_check.ts [-h] project_dir");
  console.log("案件ディレクトリ内のMarkdownリンクとQ/D参照を検査します。");
}

async function collectMarkdownFiles(
  directory: string,
  projectDir: string,
  output: string[],
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const candidate = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await collectMarkdownFiles(candidate, projectDir, output);
      continue;
    }
    if (!entry.name.endsWith(".md")) continue;

    try {
      const resolved = await resolvePathLikePython(candidate);
      const info = await stat(resolved);
      if (info.isFile() && isWithin(resolved, projectDir)) output.push(resolved);
    } catch {
      // Match Path.is_file(): inaccessible and broken entries are not files.
    }
  }
}

function compareIssues(left: Issue, right: Issue): number {
  if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1;
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  if (left.line !== right.line) return left.line - right.line;
  if (left.target !== right.target) return left.target < right.target ? -1 : 1;
  return 0;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "-h" || args[0] === "--help")) {
    usage();
    return 0;
  }
  if (args.length !== 1 || args[0].startsWith("-")) {
    usage();
    console.error("fde_check.ts: 案件ディレクトリを1つ指定してください。");
    return 2;
  }

  const suppliedPath = args[0];
  let projectDir: string;
  try {
    projectDir = await resolvePathLikePython(suppliedPath);
    if (!(await stat(projectDir)).isDirectory()) {
      console.error("案件ディレクトリを検査できません: " + suppliedPath);
      return 2;
    }
  } catch {
    console.error("案件ディレクトリを検査できません: " + suppliedPath);
    return 2;
  }

  const markdownFiles: string[] = [];
  try {
    await collectMarkdownFiles(projectDir, projectDir, markdownFiles);
    markdownFiles.sort((left, right) =>
      left === right ? 0 : left < right ? -1 : 1,
    );
  } catch (error) {
    console.error("案件内のMarkdownを列挙できません: " + errorMessage(error));
    return 2;
  }

  const issues: Issue[] = [];
  const globalDefinitions = new Set<string>();
  const references: Array<{ file: string; line: number; id: string }> = [];
  let readFailed = false;

  for (const file of markdownFiles) {
    let text: string;
    try {
      text = await readUtf8File(file);
    } catch (error) {
      console.error(
        relativePath(file, projectDir) + " を読み取れません: " + errorMessage(error),
      );
      readFailed = true;
      continue;
    }

    const visible = visibleLines(text);
    const fileDefinitions = definitions(text, file);
    const counts = new Map<string, number[]>();
    for (const definition of fileDefinitions) {
      const lineNumbers = counts.get(definition.id) ?? [];
      lineNumbers.push(definition.start);
      counts.set(definition.id, lineNumbers);
      globalDefinitions.add(definition.id);
    }

    for (const [identifier, lineNumbers] of counts) {
      if (lineNumbers.length > 1) {
        for (const duplicateLine of lineNumbers.slice(1)) {
          issues.push({
            kind: "重複定義",
            file: relativePath(file, projectDir),
            line: duplicateLine,
            target: identifier,
          });
        }
      }
    }

    const definitionLineIds = new Map<number, string>();
    for (const item of fileDefinitions) {
      definitionLineIds.set(item.start, item.id);
    }
    visible.forEach((line, index) => {
      let content = line;
      const definitionId = definitionLineIds.get(index + 1);
      if (definitionId) {
        const idPattern = new RegExp(
          "(?<![A-Za-z0-9_])" + definitionId + "(?![A-Za-z0-9_])",
          "u",
        );
        content = content.replace(idPattern, "");
      }
      for (const identifier of findIdentifiers(content)) {
        references.push({
          file,
          line: index + 1,
          id: identifier,
        });
      }
    });

    const rawLines = text.length === 0 ? [] : text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/u);
    for (const link of markdownLinks(rawLines, 1)) {
      const resolved = await resolveMarkdownTarget(file, link.target);
      if (
        !resolved.local ||
        resolved.target === null ||
        !isWithin(resolved.target, projectDir)
      ) {
        continue;
      }
      try {
        await stat(resolved.target);
      } catch {
        issues.push({
          kind: "リンク切れ",
          file: relativePath(file, projectDir),
          line: link.line,
          target: link.target,
        });
      }
    }
  }

  if (readFailed) return 2;

  for (const reference of references) {
    if (!globalDefinitions.has(reference.id)) {
      issues.push({
        kind: "未解決ID",
        file: relativePath(reference.file, projectDir),
        line: reference.line,
        target: reference.id,
      });
    }
  }

  if (issues.length === 0) {
    console.log("問題は見つかりませんでした: " + projectDir);
    return 0;
  }

  issues.sort(compareIssues);
  for (const issue of issues) {
    console.log(
      issue.kind +
        "\t" +
        issue.file +
        ":" +
        issue.line +
        "\t" +
        issue.target,
    );
  }
  return 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(errorMessage(error));
    process.exitCode = 2;
  });

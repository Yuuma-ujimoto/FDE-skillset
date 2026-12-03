/** Print the current project state and only its explicitly related evidence. */

import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import {
  STATUS_HEADINGS,
  definitions,
  extension,
  errorMessage,
  extractSections,
  findIdentifiers,
  isWithin,
  markdownLinks,
  pathExists,
  readUtf8File,
  relativePath,
  resolveMarkdownTarget,
  resolvePathLikePython,
  Utf8DecodeError,
} from "./fde_common.ts";

function usage(): void {
  console.log("usage: fde_status.ts [-h] project_dir");
  console.log("案件の現在地と、明示的に関連付けられた根拠を表示します。");
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "-h" || args[0] === "--help")) {
    usage();
    return 0;
  }
  if (args.length !== 1 || args[0].startsWith("-")) {
    usage();
    console.error("fde_status.ts: 案件ディレクトリを1つ指定してください。");
    return 2;
  }

  const suppliedPath = args[0];
  let projectDir: string;
  try {
    projectDir = await resolvePathLikePython(suppliedPath);
    if (!(await stat(projectDir)).isDirectory()) {
      console.error("案件ディレクトリを読み取れません: " + suppliedPath);
      return 2;
    }
  } catch {
    console.error("案件ディレクトリを読み取れません: " + suppliedPath);
    return 2;
  }

  const statePath = resolve(projectDir, "project-state.md");
  let stateText: string;
  try {
    stateText = await readUtf8File(statePath);
  } catch (error) {
    if (error instanceof Utf8DecodeError) {
      console.error(
        "project-state.md をUTF-8として読めません: " + errorMessage(error),
      );
    } else {
      console.error("project-state.md を読み取れません: " + errorMessage(error));
    }
    return 2;
  }

  const identifiers: string[] = [];
  const linkedPaths: Array<{
    line: number;
    href: string;
    target: string | null;
    local: boolean;
  }> = [];

  console.log("# 案件状況抜粋");
  console.log("\n案件: " + projectDir);
  console.log("\n## 現在地の要約");

  for (const title of STATUS_HEADINGS) {
    const sections = extractSections(stateText, title);
    console.log("\n### " + title);
    if (sections.length === 0) {
      console.log("見出しなし");
      continue;
    }

    for (const section of sections) {
      console.log(
        "\n出典: " +
          relativePath(statePath, projectDir) +
          ":" +
          section.start +
          "-" +
          section.end,
      );
      console.log(section.lines.join("\n"));

      for (const identifier of findIdentifiers(section.lines.join("\n"))) {
        if (!identifiers.includes(identifier)) identifiers.push(identifier);
      }
      for (const link of markdownLinks(section.lines, section.start)) {
        const resolved = await resolveMarkdownTarget(statePath, link.target);
        linkedPaths.push({
          line: link.line,
          href: link.target,
          target: resolved.target,
          local: resolved.local,
        });
      }
    }
  }

  const candidatePaths = new Map<string, string[]>();
  for (const name of ["03_questions.md", "04_decisions.md"]) {
    const candidate = await resolvePathLikePython(resolve(projectDir, name));
    candidatePaths.set(candidate, ["既定の探索先 " + name]);
  }

  const brokenLinks: Array<{ line: number; href: string }> = [];
  const outsideLinks: Array<{ line: number; href: string }> = [];
  for (const link of linkedPaths) {
    if (!link.local || link.target === null) continue;
    if (!isWithin(link.target, projectDir)) {
      outsideLinks.push({ line: link.line, href: link.href });
      continue;
    }
    if (extension(link.target) === ".md") {
      const reasons = candidatePaths.get(link.target) ?? [];
      reasons.push("project-state.md:" + link.line + " のリンク " + link.href);
      candidatePaths.set(link.target, reasons);
      if (!(await pathExists(link.target))) {
        brokenLinks.push({ line: link.line, href: link.href });
      }
    }
  }

  if (brokenLinks.length > 0 || outsideLinks.length > 0) {
    console.log("\n## 明示されたリンクの確認");
    for (const link of brokenLinks) {
      console.log(
        "- 参照切れ: project-state.md:" + link.line + " → " + link.href,
      );
    }
    for (const link of outsideLinks) {
      console.log(
        "- 案件ディレクトリ外のため未参照: project-state.md:" +
          link.line +
          " → " +
          link.href,
      );
    }
  }

  const foundDefinitions = new Map<
    string,
    ReturnType<typeof definitions>
  >();
  for (const identifier of identifiers) {
    foundDefinitions.set(identifier, []);
  }
  const readErrors: string[] = [];

  for (const candidate of candidatePaths.keys()) {
    if (!isWithin(candidate, projectDir)) continue;
    if (!(await pathExists(candidate))) continue;
    try {
      if (!(await stat(candidate)).isFile()) continue;
    } catch {
      continue;
    }
    try {
      const text = await readUtf8File(candidate);
      for (const definition of definitions(text, candidate)) {
        const matches = foundDefinitions.get(definition.id);
        if (matches) matches.push(definition);
      }
    } catch (error) {
      readErrors.push(
        relativePath(candidate, projectDir) + ": " + errorMessage(error),
      );
    }
  }

  if (identifiers.length > 0) {
    console.log("\n## 関連する質問・判断の記録");
    for (const identifier of identifiers) {
      const matches = foundDefinitions.get(identifier) ?? [];
      console.log("\n### " + identifier);
      if (matches.length === 0) {
        const locations = Array.from(candidatePaths.keys())
          .map((path) => relativePath(path, projectDir))
          .join(", ");
        console.log("定義を特定できません。確認先: " + (locations || "なし"));
        continue;
      }
      if (matches.length > 1) console.log("複数の定義候補があります。");

      const seen = new Set<string>();
      for (const definition of matches) {
        const key = definition.source + "\0" + definition.start;
        if (seen.has(key)) continue;
        seen.add(key);
        console.log(
          "\n出典: " +
            relativePath(definition.source, projectDir) +
            ":" +
            definition.start +
            "-" +
            definition.end,
        );
        console.log(definition.lines.join("\n"));
      }
    }
  }

  if (readErrors.length > 0) {
    console.log("\n## 読み取れなかった参照先");
    for (const error of readErrors) console.log("- " + error);
  }
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(errorMessage(error));
    process.exitCode = 2;
  });

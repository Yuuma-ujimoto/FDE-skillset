/** Initialize an FDE case directory from the project templates. */

import { constants } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  stat,
  unlink,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  errorMessage,
  isWithin,
  isFile,
  resolvePathLikePython,
} from "./fde_common.ts";

const TEMPLATE_NAMES = [
  "project-state.md",
  "01_context.md",
  "02_analysis.md",
  "03_questions.md",
  "04_decisions.md",
] as const;

function usage(): void {
  console.log("usage: fde_init.ts [-h] project_dir");
  console.log("FDE案件の初期記録をテンプレートから作成します。");
}

async function lexicalPathExists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      ((error as { code: unknown }).code === "ENOENT" ||
        (error as { code: unknown }).code === "ENOTDIR")
    ) {
      return false;
    }
    throw error;
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "-h" || args[0] === "--help")) {
    usage();
    return 0;
  }
  if (args.length !== 1 || args[0].startsWith("-")) {
    usage();
    console.error("fde_init.ts: 作成する案件ディレクトリを1つ指定してください。");
    return 2;
  }

  const scriptDirectory = dirname(resolve(process.argv[1]));
  const repoRoot = resolve(scriptDirectory, "../..");
  const templatesDirectory = resolve(
    repoRoot,
    ".agents/skills/fde-discovery/assets/templates",
  );
  const destination = await resolvePathLikePython(args[0]);
  const skillDistribution = await resolvePathLikePython(
    resolve(repoRoot, ".agents/skills"),
  );

  if (isWithin(destination, skillDistribution)) {
    console.error(
      "配布用の .agents/skills/ 配下は案件の初期化先にできません。",
    );
    return 2;
  }

  const missingSources: string[] = [];
  for (const name of TEMPLATE_NAMES) {
    if (!(await isFile(resolve(templatesDirectory, name)))) {
      missingSources.push(name);
    }
  }
  if (missingSources.length > 0) {
    console.error("テンプレートが見つかりません: " + missingSources.join(", "));
    return 2;
  }

  if (await lexicalPathExists(destination)) {
    try {
      if (!(await stat(destination)).isDirectory()) {
        console.error("初期化先がディレクトリではありません: " + destination);
        return 2;
      }
    } catch (error) {
      console.error("初期化先を確認できません: " + errorMessage(error));
      return 2;
    }
  }

  try {
    await mkdir(destination, { recursive: true });
  } catch (error) {
    console.error("初期化先を作成できません: " + errorMessage(error));
    return 2;
  }

  const created: string[] = [];
  const preserved: string[] = [];
  const conflicts: string[] = [];

  for (const name of TEMPLATE_NAMES) {
    const source = resolve(templatesDirectory, name);
    const target = resolve(destination, name);
    if (await lexicalPathExists(target)) {
      try {
        if ((await stat(target)).isFile()) preserved.push(name);
        else conflicts.push(name);
      } catch {
        conflicts.push(name);
      }
      continue;
    }

    try {
      await copyFile(source, target, constants.COPYFILE_EXCL);
      created.push(name);
    } catch (error) {
      try {
        await unlink(target);
      } catch {
        // A partial copy may not have created a target.
      }
      conflicts.push(name + "（コピー失敗: " + errorMessage(error) + "）");
    }
  }

  console.log("案件ディレクトリ: " + destination);
  console.log("作成: " + (created.length > 0 ? created.join(", ") : "なし"));
  console.log(
    "既存のため保持: " +
      (preserved.length > 0 ? preserved.join(", ") : "なし"),
  );
  if (conflicts.length > 0) {
    console.error("作成できなかった項目: " + conflicts.join(", "));
    return 2;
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

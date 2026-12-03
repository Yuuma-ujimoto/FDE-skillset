/**
 * TypeScript reading companion for scripts/fde_common.py.
 * The FDE skills continue to call the Python command-line scripts.
 */

import { lstat, readFile, readlink, realpath, stat } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  relative as relativeFrom,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const STATUS_HEADINGS = [
  "現在のフェーズ",
  "ネクストアクション",
  "ブロッカー",
  "顧客への確認事項",
] as const;

const ID_RE = /(?<![A-Za-z0-9_])([QD][0-9]+)(?![A-Za-z0-9_])/gu;
const HEADING_RE = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/u;
const DEFINITION_RE = /^([QD][0-9]+)(?=$|[\s:：,，.。;；、()（）\-—–])/u;
const LINK_RE = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))/gu;
const FENCE_RE = /^\s*(`{3,}|~{3,})/u;
const INLINE_CODE_RE = /(`+).*?\1/gu;
const LINE_BREAK_RE = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/u;

export type Heading = {
  index: number;
  depth: number;
  title: string;
};

export type MarkdownSection = {
  start: number;
  end: number;
  lines: string[];
};

export type MarkdownLink = {
  line: number;
  target: string;
};

export type Definition = {
  id: string;
  source: string;
  start: number;
  end: number;
  lines: string[];
};

export class Utf8DecodeError extends Error {}

export async function readUtf8File(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Utf8DecodeError("ファイルに不正なUTF-8があります");
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return undefined;
}

/**
 * Match pathlib.Path.resolve(): canonicalize existing path segments while
 * retaining a normalized path when the final target does not exist yet.
 */
export async function resolvePathLikePython(
  filePath: string,
  seen = new Set<string>(),
): Promise<string> {
  const absolutePath = resolve(filePath);
  if (seen.has(absolutePath)) return absolutePath;

  try {
    return await realpath(absolutePath);
  } catch (error) {
    const code = errorCode(error);
    if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "ELOOP") {
      throw error;
    }
  }

  const nextSeen = new Set(seen);
  nextSeen.add(absolutePath);

  try {
    const info = await lstat(absolutePath);
    if (info.isSymbolicLink()) {
      const link = await readlink(absolutePath);
      const linkPath = isAbsolute(link)
        ? link
        : resolve(dirname(absolutePath), link);
      return resolvePathLikePython(linkPath, nextSeen);
    }
  } catch (error) {
    const code = errorCode(error);
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
  }

  const parent = dirname(absolutePath);
  if (parent === absolutePath) return absolutePath;
  const resolvedParent = await resolvePathLikePython(parent, nextSeen);
  return resolve(resolvedParent, basename(absolutePath));
}

export function isWithin(filePath: string, root: string): boolean {
  const relativePath = relativeFrom(resolve(root), resolve(filePath));
  return (
    relativePath === "" ||
    (relativePath !== ".." &&
      !relativePath.startsWith(".." + sep) &&
      !isAbsolute(relativePath))
  );
}

export function relativePath(filePath: string, root: string): string {
  return relativeFrom(root, filePath).split(sep).join("/");
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const lines = text.split(LINE_BREAK_RE);
  if (/[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]$/u.test(text)) lines.pop();
  return lines;
}

/** Hide fenced and inline code while preserving original line numbers. */
export function visibleLines(text: string): string[] {
  const result: string[] = [];
  let fenceChar: string | null = null;
  let fenceSize = 0;

  for (const line of splitLines(text)) {
    const fenceMatch = line.match(FENCE_RE);
    if (fenceChar !== null) {
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (marker[0] === fenceChar && marker.length >= fenceSize) {
          fenceChar = null;
          fenceSize = 0;
        }
      }
      result.push("");
      continue;
    }

    if (fenceMatch) {
      const marker = fenceMatch[1];
      fenceChar = marker[0];
      fenceSize = marker.length;
      result.push("");
      continue;
    }

    result.push(line.replace(INLINE_CODE_RE, ""));
  }
  return result;
}

export function headings(lines: string[]): Heading[] {
  const found: Heading[] = [];
  lines.forEach((line, index) => {
    const match = line.match(HEADING_RE);
    if (match) {
      found.push({
        index,
        depth: match[1].length,
        title: match[2].trim(),
      });
    }
  });
  return found;
}

export function extractSections(text: string, title: string): MarkdownSection[] {
  const rawLines = splitLines(text);
  const parsedHeadings = headings(visibleLines(text));
  const result: MarkdownSection[] = [];

  parsedHeadings.forEach((heading, position) => {
    if (heading.title !== title) return;
    let end = rawLines.length;
    for (const next of parsedHeadings.slice(position + 1)) {
      if (next.depth <= heading.depth) {
        end = next.index;
        break;
      }
    }
    result.push({
      start: heading.index + 1,
      end,
      lines: rawLines.slice(heading.index, end),
    });
  });
  return result;
}

export function markdownLinks(
  lines: string[],
  firstLine = 1,
): MarkdownLink[] {
  const links: MarkdownLink[] = [];
  visibleLines(lines.join("\n")).forEach((line, offset) => {
    for (const match of line.matchAll(LINK_RE)) {
      links.push({
        line: firstLine + offset,
        target: match[1] || match[2],
      });
    }
  });
  return links;
}

export async function resolveMarkdownTarget(
  source: string,
  href: string,
): Promise<{ target: string | null; local: boolean }> {
  const trimmedHref = href.trim();
  if (
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(trimmedHref) ||
    trimmedHref.startsWith("//")
  ) {
    return { target: null, local: false };
  }
  try {
    const url = new URL(trimmedHref, pathToFileURL(source));
    if (url.protocol !== "file:" || url.host !== "") {
      return { target: null, local: false };
    }
    url.search = "";
    url.hash = "";
    return {
      target: await resolvePathLikePython(fileURLToPath(url)),
      local: true,
    };
  } catch {
    return { target: null, local: false };
  }
}

export function headingDefinitionId(title: string): string | null {
  return title.match(DEFINITION_RE)?.[1] ?? null;
}

export function findIdentifiers(text: string): string[] {
  return Array.from(text.matchAll(ID_RE), (match) => match[1]);
}

export function definitions(text: string, source: string): Definition[] {
  const rawLines = splitLines(text);
  const parsedHeadings = headings(visibleLines(text));
  const result: Definition[] = [];

  parsedHeadings.forEach((heading, position) => {
    const identifier = headingDefinitionId(heading.title);
    if (!identifier) return;

    let end = rawLines.length;
    for (const next of parsedHeadings.slice(position + 1)) {
      if (next.depth <= heading.depth) {
        end = next.index;
        break;
      }
    }
    result.push({
      id: identifier,
      source,
      start: heading.index + 1,
      end,
      lines: rawLines.slice(heading.index, end),
    });
  });
  return result;
}

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await realpath(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function isFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

export function extension(filePath: string): string {
  return extname(filePath).toLowerCase();
}

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** Never the agent's own work, and often thousands of files. */
const IGNORED_NAMES = new Set([".git", "node_modules"]);

/** Content hash per workspace-relative POSIX path. */
export type WorkspaceSnapshot = ReadonlyMap<string, string>;

/** Hash every regular file in the workspace. Symlinks are not followed. */
export async function snapshotWorkspace(workspaceDir: string): Promise<WorkspaceSnapshot> {
  const snapshot = new Map<string, string>();
  await walk(path.resolve(workspaceDir), "", snapshot);
  return snapshot;
}

/**
 * Files that are new or different since `before`, whatever tool wrote them.
 * `excludedPaths` are workspace-relative files or directories the harness put
 * there itself, such as staged skills.
 */
export async function changedWorkspaceFiles(
  workspaceDir: string,
  before: WorkspaceSnapshot,
  excludedPaths: readonly string[] = [],
): Promise<string[]> {
  const after = await snapshotWorkspace(workspaceDir);
  return [...after]
    .filter(([file, hash]) => before.get(file) !== hash)
    .map(([file]) => file)
    .filter((file) => !excludedPaths.some((excluded) => file === excluded || file.startsWith(`${excluded}/`)))
    .sort();
}

async function walk(root: string, relativeDir: string, snapshot: Map<string, string>): Promise<void> {
  const entries = await readdir(path.join(root, relativeDir), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const relative = path.posix.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      await walk(root, relative, snapshot);
    } else if (entry.isFile()) {
      const content = await readFile(path.join(root, relative)).catch(() => null);
      if (content) snapshot.set(relative, createHash("sha1").update(content).digest("hex"));
    }
  }
}

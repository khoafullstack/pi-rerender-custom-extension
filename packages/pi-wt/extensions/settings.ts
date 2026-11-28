import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { access, link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { withFileMutationQueue, type ExtensionContext } from "@earendil-works/pi-coding-agent";

export type ConfigContext = Pick<ExtensionContext, "cwd" | "isProjectTrusted">;

export interface WtSettings {
  statusBar: boolean; toolCards: boolean; diffPreview: boolean;
  editor: boolean; todos: boolean; ask: boolean; welcome: boolean; userMessage: boolean;
  centeredPicker: boolean;
}
export const DEFAULT_SETTINGS: WtSettings = {
  statusBar: true, toolCards: true, diffPreview: true,
  editor: true, todos: true, ask: true, welcome: true, userMessage: true,
  centeredPicker: false,
};
const FILE_NAME = "pi-wt-settings.json";
export function globalSettingsPath(home = homedir()): string { return join(home, ".pi", "agent", FILE_NAME); }
export function projectSettingsPath(cwd: string): string { return join(cwd, ".pi", FILE_NAME); }
export function defaultSettings(): WtSettings { return { ...DEFAULT_SETTINGS }; }

/** UI flags retain project overrides. Unknown keys and non-boolean values warn without breaking. */
export function loadSettings(cwd: string, home = homedir()): { settings: WtSettings; errors: string[] } {
  const errors: string[] = [];
  const settings = { ...DEFAULT_SETTINGS };
  for (const path of [globalSettingsPath(home), projectSettingsPath(cwd)]) {
    try {
      const data: unknown = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
      if (!record(data)) throw new Error("expected a JSON object");
      for (const [key, value] of Object.entries(data)) {
        if (!Object.hasOwn(DEFAULT_SETTINGS, key)) {
          if (key === "btw" || key === "advisor" || key === "plan" || key === "turnSeparator") continue; // Legacy keys are ignored.
          errors.push(`${path}: unknown key "${key}"`);
        } else if (typeof value !== "boolean") errors.push(`${path}: "${key}" must be true or false`);
        else settings[key as keyof WtSettings] = value;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { settings, errors };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function writeAtomic(target: string, data: unknown, createOnly = false): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    if (createOnly) {
      try { await link(temporary, target); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    } else await rename(temporary, target);
  } finally { await rm(temporary, { force: true }); }
}

async function ensureFile(target: string, createDefaults: boolean): Promise<void> {
  await withFileMutationQueue(target, async () => {
    if (!createDefaults) return;
    try { await access(target); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await writeAtomic(target, defaultSettings(), true);
    }
  });
}

export async function ensureGlobalConfig(home = homedir()): Promise<string> {
  const target = globalSettingsPath(home);
  await ensureFile(target, true);
  return target;
}

export async function ensureSettings(_ctx: ConfigContext, home = homedir()): Promise<void> {
  await ensureGlobalConfig(home);
}

export function configPaths(ctx: ConfigContext, home = homedir()) {
  return { global: globalSettingsPath(home), project: projectSettingsPath(ctx.cwd) };
}

export async function readSettingsFile(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const data: unknown = JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
    if (!record(data)) throw new Error(`${path}: expected a JSON object`);
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

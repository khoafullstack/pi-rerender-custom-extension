import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const FILE_NAME = "pi-wt-settings.json";
export function globalSettingsPath(home = homedir()): string {
  return join(home, ".pi", "agent", FILE_NAME);
}

export interface WebToolsKeys {
  exaApiKey?: string;
  youApiKey?: string;
}

/**
 * Keys live under top-level `web-tools` in pi-wt-settings.json:
 * `{ "web-tools": { "exa-api-key": "...", "you-api-key": "..." } }`.
 * Missing file, bad JSON or absent keys yield an empty object; tools throw a
 * clear error telling the user which key to fill in.
 */
export function loadWebToolsKeys(home = homedir()): WebToolsKeys {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(globalSettingsPath(home), "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
  if (typeof data !== "object" || data === null) return {};
  const section = (data as Record<string, unknown>)["web-tools"];
  if (typeof section !== "object" || section === null) return {};
  const record = section as Record<string, unknown>;
  const out: WebToolsKeys = {};
  if (typeof record["exa-api-key"] === "string" && record["exa-api-key"].trim()) {
    out.exaApiKey = record["exa-api-key"].trim();
  }
  if (typeof record["you-api-key"] === "string" && record["you-api-key"].trim()) {
    out.youApiKey = record["you-api-key"].trim();
  }
  return out;
}

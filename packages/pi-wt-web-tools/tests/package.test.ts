import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import registerPackage from "../extensions/index.ts";
import { loadWebToolsKeys } from "../extensions/settings.ts";

function host() {
  const tools = new Map<string, { execute: (...args: any[]) => Promise<any> }>();
  const pi = {
    registerTool: (tool: { name: string; execute: (...args: any[]) => Promise<any> }) => tools.set(tool.name, tool),
  } as unknown as ExtensionAPI;
  registerPackage(pi);
  return tools;
}

test("registers web-search and web-fetch", () => {
  const tools = host();
  assert.deepEqual([...tools.keys()].sort(), ["web-fetch", "web-search"]);
});

test("loadWebToolsKeys reads exa/you keys and ignores junk", async () => {
  const home = await mkdtemp(join(tmpdir(), "wt-web-"));
  try {
    assert.deepEqual(loadWebToolsKeys(home), {});
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(home, ".pi", "agent"), { recursive: true });
    await writeFile(join(home, ".pi", "agent", "pi-wt-settings.json"), "{bad");
    assert.deepEqual(loadWebToolsKeys(home), {});
    await writeFile(join(home, ".pi", "agent", "pi-wt-settings.json"), JSON.stringify({
      "web-tools": { "exa-api-key": " exa1 ", "you-api-key": "you1", other: 1 },
    }));
    assert.deepEqual(loadWebToolsKeys(home), { exaApiKey: "exa1", youApiKey: "you1" });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("web-search without keys errors clearly", async () => {
  const tools = host();
  const home = await mkdtemp(join(tmpdir(), "wt-web-"));
  const original = process.env.HOME;
  const originalProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    await assert.rejects(
      tools.get("web-search")!.execute("1", { query: "test" }, undefined, undefined, {}),
      /missing web-tools.*api-key/,
    );
    await assert.rejects(
      tools.get("web-fetch")!.execute("1", { url: "https://example.com", provider: "exa" }, undefined, undefined, {}),
      /missing web-tools.exa-api-key/,
    );
  } finally {
    if (original !== undefined) process.env.HOME = original;
    if (originalProfile !== undefined) process.env.USERPROFILE = originalProfile;
    await rm(home, { recursive: true, force: true });
  }
});

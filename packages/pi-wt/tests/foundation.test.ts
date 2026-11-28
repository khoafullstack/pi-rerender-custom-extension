import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ensureGlobalConfig } from "../extensions/settings.ts";
import { defaultSettings } from "../extensions/settings.ts";

test("global config bootstrap creates complete defaults once and keeps existing user content", async () => {
  const root = await mkdtemp(join(tmpdir(), "wt-bootstrap-"));
  try {
    const paths = await Promise.all([ensureGlobalConfig(root), ensureGlobalConfig(root)]);
    assert.equal(paths[0], paths[1]);
    assert.deepEqual(JSON.parse(await readFile(paths[0], "utf8")), defaultSettings());
    assert.deepEqual(await readdir(join(root, ".pi", "agent")), ["pi-wt-settings.json"]);
    const userConfig = '{"welcome":false}\n';
    await writeFile(paths[0], userConfig);
    await ensureGlobalConfig(root);
    assert.equal(await readFile(paths[0], "utf8"), userConfig);
    await writeFile(paths[0], "{invalid JSON");
    await ensureGlobalConfig(root);
    assert.equal(await readFile(paths[0], "utf8"), "{invalid JSON");
  } finally { await rm(root, { recursive: true, force: true }); }
});

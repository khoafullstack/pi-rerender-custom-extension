import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultSettings, ensureSettings, loadSettings } from "../extensions/settings.ts";

async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "wt-settings-"));
  const ctx = { cwd: join(home, "project"), isProjectTrusted: () => true };
  return { home, ctx, cleanup: () => rm(home, { recursive: true, force: true }) };
}

test("bootstrap creates UI defaults once and keeps existing content", async () => {
  const f = await fixture();
  try {
    await Promise.all([ensureSettings(f.ctx, f.home), ensureSettings(f.ctx, f.home)]);
    const path = join(f.home, ".pi", "agent", "pi-wt-settings.json");
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), defaultSettings());
    const userConfig = '{"welcome":false}\n';
    await writeFile(path, userConfig);
    await ensureSettings(f.ctx, f.home);
    assert.equal(await readFile(path, "utf8"), userConfig);
  } finally { await f.cleanup(); }
});

test("loading merges project overrides and ignores legacy mode sections", async () => {
  const f = await fixture();
  try {
    await ensureSettings(f.ctx, f.home);
    const { settings, errors } = loadSettings(f.ctx.cwd, f.home);
    assert.equal(settings.welcome, true);
    assert.deepEqual(errors, []);
    await writeFile(join(f.home, ".pi", "agent", "pi-wt-settings.json"),
      JSON.stringify({ welcome: false, btw: { thinkingLevel: "high" }, advisor: {}, plan: {} }));
    await mkdir(join(f.ctx.cwd, ".pi"), { recursive: true });
    await writeFile(join(f.ctx.cwd, ".pi", "pi-wt-settings.json"), JSON.stringify({ welcome: true }));
    const merged = loadSettings(f.ctx.cwd, f.home);
    assert.equal(merged.settings.welcome, true);
    assert.equal(merged.errors.length, 0);
  } finally { await f.cleanup(); }
});

test("loading warns on unknown keys and non-boolean values", async () => {
  const f = await fixture();
  try {
    await ensureSettings(f.ctx, f.home);
    await writeFile(join(f.home, ".pi", "agent", "pi-wt-settings.json"),
      JSON.stringify({ welcome: "yes", extra: 1 }));
    const { settings, errors } = loadSettings(f.ctx.cwd, f.home);
    assert.equal(settings.welcome, true);
    assert.equal(errors.length, 2);
  } finally { await f.cleanup(); }
});

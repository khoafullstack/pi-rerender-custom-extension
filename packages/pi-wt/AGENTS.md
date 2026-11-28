# pi-wt

One Pi package combining Work Together's UI and BTW side conversations. Follow repository `../../AGENTS.md` and the module guides in `extensions/ui/AGENTS.md` and `extensions/mode/AGENTS.md`.

## Layout

- `extensions/index.ts`: the only manifest entry point, registering UI before BTW.
- `extensions/settings.ts`: UI settings schema, paths and bootstrap; initialization runs before module session handlers.
- `extensions/ui/`: UI modules and `registerUi()`; existing UI settings and names are preserved.
- `extensions/mode/`: BTW modules and `registerMode()` (single `/btw` command).
- `themes/`: four bundled dark themes.
- `tests/`: BTW, settings and combined package integration tests.
- `docs/ui.md`, `docs/mode.md`: user documentation.

## Compatibility

- Keep commands/tools named `wt-ui-*`, plus `/wt-ui` and `/btw`.
- All features use `~/.pi/agent/pi-wt-settings.json` and optional project `.pi/pi-wt-settings.json`. Only top-level UI flags are read; legacy `btw`/`advisor`/`plan` sections are ignored.
- `/btw <question>` asks a side question with main-session context. Each question gets a fresh read-only child (`read/grep/find/ls`) using the main model and thinking level. The overlay shows only the latest answer; completed exchanges persist as hidden entries. No config/clear commands, no advisor.
- Both the root and package manifests load only `extensions/index.ts`. Module entry points export named registration functions; they are not separate extensions.
- UI tool cards also render every `mcp__*` tool and the MCP resource tools (`list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`).
- UI tool cards also render Pi's `codemode` tool (nested calls live, output preview, expandable script).
- Host SDK dependencies remain peers with `"*"`; TypeScript loads through jiti without a build.
- Run `pnpm --filter pi-wt test` after installing peers. Validate syntax with `node --experimental-strip-types --check` and exercise the combined entry point when changing registration or lifecycle behavior.

## Verification (2026-11-28)

- Removed plan mode, advisor, BTW config/clear commands, model selector, transcript/llm helpers and mode settings. `/btw` is stateless per question, uses the main model/thinking, and shows only the latest answer.
- 28 tests pass (BTW prompt/queue/restore/overlay/SDK, settings bootstrap/merge/warnings, package registration, UI cards).

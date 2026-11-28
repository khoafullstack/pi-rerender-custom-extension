# pi-wt mode: BTW

Module guide for coding agents. Package-wide rules live in `../../AGENTS.md`.
User documentation is in `../../docs/mode.md`.

BTW is a single `/btw <question>` command: a side question answered with
main-session context, shown in an overlay (or a visible note outside TUI).
No configuration, no model picker, no history view — each question gets a fresh
child session using the main model and thinking level.

## Layout

```
extensions/mode/
├─ AGENTS.md       # this guide
├─ index.ts       # registerMode(): registers /btw only
└─ btw/
   ├─ commands.ts # /btw handler, overlay lifecycle, Ctrl+Alt+B focus shortcut
   ├─ session.ts  # fresh child per question: seed, prompt queue, dispose
   ├─ state.ts    # completed exchanges (hidden entries, restore on start/tree)
   └─ overlay.ts  # overlay component: latest answer only, streaming, scroll
```

## Rules

- Child session: `createAgentSession({ sessionManager: SessionManager.inMemory(cwd), model: ctx.model, tools: [read, grep, find, ls], resourceLoader })`. Dispose after each answer; never reuse across questions.
- Seed: current main-branch messages via `buildSessionContext(...).messages` (converted with `convertToLlm`), plus a marker pair. Never inherit the parent's system/tool loadout.
- Sub-session loads no extensions: `btwResourceLoader` returns empty skills/prompts/themes/agents and the parent system prompt (date/cwd stripped) plus a `<btw_capabilities>` block.
- Share the parent provider/auth runtime through the registry bridge in `parentModelRuntime`; fail explicitly on incompatible Pi versions.
- No processes, watchers or timers in the factory. Clean up in an idempotent `session_shutdown`: abort the queue, dismiss the overlay.
- Prompt queue: a promise chain serializes turns. A generation counter drops stale work after abort/restore.
- Persistence: `wt-btw-thread-entry` via `pi.appendEntry` only (restored, never sent to the main model). `wt-btw-note` via `pi.sendMessage` only outside TUI.
- UI only in `ctx.mode === "tui"`; non-TUI requires an inline question.
- `Ctrl+Alt+B` is fixed (no config). Esc aborts a busy thread first, then dismisses.

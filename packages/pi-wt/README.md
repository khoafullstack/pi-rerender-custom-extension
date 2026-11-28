# pi-wt

Work Together for the [Pi coding agent](https://pi.dev): terminal UI, four dark themes, plan/question tools and context-aware BTW side conversations in one package.

```sh
pi install ./packages/pi-wt
# or try for one session
pi -e ./packages/pi-wt
```

Pi loads TypeScript directly; no build step. Tested with Pi 1.1.0.

## Features

| Feature | Documentation |
| --- | --- |
| Status bar, tool cards/diffs, editor, welcome header, turn separators, plan and question tools, themes | [UI guide](./docs/ui.md) |
| BTW side thread with main context, read-only tools and saved exchanges | [BTW guide](./docs/mode.md) |

## Configuration

All features use one settings file: `~/.pi/agent/pi-wt-settings.json`, optionally overridden by project `.pi/pi-wt-settings.json`.

- `/wt-ui` reports the top-level UI flags in that file.
- `/btw <question>` opens the context-aware side thread. Legacy `btw`/`advisor`/`plan` sections in existing files are ignored.

Missing global settings are created with UI defaults at session start. Reload after changing UI settings.

## Migrating from the separate packages

Replace installed local paths for `packages/pi-wt-ui` and `packages/pi-wt-mode` with `packages/pi-wt`. Existing Git resource filters must use `packages/pi-wt/extensions/index.ts`; root Git installs already declare this one entry point and all four themes. Remove old package registrations before loading the merged package to avoid duplicate commands and tools.

## Development

```sh
pnpm --filter pi-wt test
```

Pi SDK packages are peer dependencies. Tests cover BTW behavior and registration of UI tools through the combined entry point. See [AGENTS.md](./AGENTS.md) for module conventions.

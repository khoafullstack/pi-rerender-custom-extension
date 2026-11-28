# pi-wt-web-tools

One Pi package providing `web-search` and `web-fetch` via Exa and You.com. Follow repository `../../AGENTS.md`. No imports from other packages.

## Layout

- `extensions/index.ts`: the only manifest entry point, registering both tools.
- `extensions/settings.ts`: `loadWebToolsKeys()` reads `web-tools.exa-api-key` / `web-tools.you-api-key` from the global `pi-wt-settings.json`.
- `extensions/search.ts`: `web-search`. Exa `POST /search` first, You.com `GET /search` fallback.
- `extensions/fetch.ts`: `web-fetch`. Exa `POST /contents` first, raw HTTP + HTML-to-text fallback.
- `tests/`: registration and settings tests (no live network calls).

# pi-wt-web-tools

Web search and fetch for the [Pi coding agent](https://pi.dev): `web-search` and `web-fetch` tools via Exa and You.com.

```sh
pi install ./packages/pi-wt-web-tools
# or try for one session
pi -e ./packages/pi-wt-web-tools
```

Pi loads TypeScript directly; no build step.

## Tools

| Tool | What it does |
| --- | --- |
| `web-search` | Search the web. `auto` (default) tries Exa, falls back to You.com. Force one with `provider: "exa"` or `"you"`. |
| `web-fetch` | Fetch a page as text. `auto` (default) tries Exa contents, falls back to plain HTTP. `raw` skips Exa. |

## Configuration

API keys live in `~/.pi/agent/pi-wt-settings.json` under `web-tools`:

```json
{
  "web-tools": {
    "exa-api-key": "…",
    "you-api-key": "…"
  }
}
```

Only the providers with keys are used. Tools throw a clear error naming the missing key. Raw HTTP fetch needs no key.

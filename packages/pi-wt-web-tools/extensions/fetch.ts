import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { loadWebToolsKeys } from "./settings.ts";

const TOOL_NAME = "web-fetch";
const TIMEOUT_MS = 30_000;
const MAX_CHARS = 12_000;

const FetchParams = Type.Object({
  url: Type.String({ minLength: 1, description: "Page URL to fetch" }),
  provider: Type.Optional(StringEnum(["auto", "exa", "raw"] as const, {
    description: "auto tries Exa contents first, then plain HTTP (default: auto)",
  })),
  maxChars: Type.Optional(Type.Number({ minimum: 500, maximum: 30_000, description: "Max characters (default 12000)" })),
});

async function fetchText(url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("web-fetch: request timed out")), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`web-fetch: ${url} returned ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

async function fetchExa(apiKey: string, url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("web-fetch: request timed out")), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.exa.ai/contents", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify({ urls: [url], text: true }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`web-fetch: exa contents returned ${res.status}`);
    const data = await res.json() as { results?: { text?: string; title?: string }[] };
    const text = data.results?.[0]?.text?.trim() ?? "";
    if (!text) throw new Error("web-fetch: exa returned no text");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export function registerWebFetch(pi: ExtensionAPI): void {
  pi.registerTool({
    name: TOOL_NAME,
    label: "Fetch",
    description:
      "Fetch a web page as text. Tries Exa contents first, then plain HTTP. "
      + "Needs web-tools.exa-api-key in pi-wt-settings.json for the Exa path (raw HTTP needs no key).",
    parameters: FetchParams,
    annotations: { readOnlyHint: true, openWorldHint: true },

    async execute(_id, params, _signal, _onUpdate, _ctx: ExtensionContext) {
      const maxChars = params.maxChars ?? MAX_CHARS;
      const provider = params.provider ?? "auto";
      const keys = loadWebToolsKeys();

      if (provider !== "raw" && keys.exaApiKey) {
        try {
          const text = await fetchExa(keys.exaApiKey, params.url);
          return formatResult(text.slice(0, maxChars), "exa", text.length > maxChars);
        } catch (error) {
          if (provider === "exa") throw new Error(error instanceof Error ? error.message : String(error));
        }
      } else if (provider === "exa" && !keys.exaApiKey) {
        throw new Error("web-fetch: missing web-tools.exa-api-key in pi-wt-settings.json");
      }

      const res = await fetchText(params.url, { headers: { "User-Agent": "Mozilla/5.0 (pi-wt-web-tools)" } });
      const contentType = res.headers.get("content-type") ?? "";
      const body = await res.text();
      const text = contentType.includes("html") ? htmlToText(body) : body.trim();
      if (!text) throw new Error("web-fetch: page returned no text");
      return formatResult(text.slice(0, maxChars), "raw", text.length > maxChars);
    },

    renderCall(args, theme) {
      return new Text(
        theme.fg("toolTitle", theme.bold("fetch ")) + theme.fg("muted", String(args.url ?? "")),
        0, 0,
      );
    },
    renderResult(result, _options, theme) {
      const first = result.content[0];
      const text = first?.type === "text" ? first.text : "";
      return new Text(theme.fg("success", "✓ ") + theme.fg("muted", `${text.length} chars`), 0, 0);
    },
  });
}

function formatResult(text: string, provider: string, truncated: boolean) {
  return {
    content: [{ type: "text", text: truncated ? `${text}\n…(truncated)` : text } as const],
    details: { provider, truncated },
  };
}

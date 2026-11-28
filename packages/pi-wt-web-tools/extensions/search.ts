import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { loadWebToolsKeys } from "./settings.ts";

const TOOL_NAME = "web-search";
const TIMEOUT_MS = 30_000;

const SearchParams = Type.Object({
  query: Type.String({ minLength: 1, description: "Search query" }),
  provider: Type.Optional(StringEnum(["auto", "exa", "you"] as const, {
    description: "auto tries Exa first, then You.com (default: auto)",
  })),
  count: Type.Optional(Type.Number({ minimum: 1, maximum: 10, description: "Max results (default 5)" })),
});

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

async function fetchJson(url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("web-search: request timed out")), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`web-search: ${url} returned ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchExa(apiKey: string, query: string, count: number): Promise<SearchResult[]> {
  const data = await fetchJson("https://api.exa.ai/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({ query, numResults: count, type: "auto" }),
  }) as { results?: { title?: string; url?: string; snippet?: string; text?: string }[] };
  return (data.results ?? []).map((r) => ({
    title: r.title ?? r.url ?? "untitled",
    url: r.url ?? "",
    snippet: r.snippet ?? r.text?.slice(0, 300) ?? "",
  })).filter((r) => r.url);
}

async function searchYou(apiKey: string, query: string, count: number): Promise<SearchResult[]> {
  const url = `https://api.ydc-index.io/search?query=${encodeURIComponent(query)}&num_web_results=${count}`;
  const data = await fetchJson(url, {
    headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
  }) as { hits?: { title?: string; url?: string; snippets?: { text?: string }[]; description?: string }[] };
  return (data.hits ?? []).map((h) => ({
    title: h.title ?? h.url ?? "untitled",
    url: h.url ?? "",
    snippet: h.snippets?.map((s) => s.text ?? "").join(" ").slice(0, 300) ?? h.description?.slice(0, 300) ?? "",
  })).filter((r) => r.url);
}

export function registerWebSearch(pi: ExtensionAPI): void {
  pi.registerTool({
    name: TOOL_NAME,
    label: "Search",
    description:
      "Search the web. Tries Exa first, then You.com (or force one with provider). "
      + "Needs web-tools.exa-api-key and/or web-tools.you-api-key in pi-wt-settings.json.",
    parameters: SearchParams,
    annotations: { readOnlyHint: true, openWorldHint: true },

    async execute(_id, params, _signal, _onUpdate, _ctx: ExtensionContext) {
      const count = params.count ?? 5;
      const provider = params.provider ?? "auto";
      const keys = loadWebToolsKeys();
      const errors: string[] = [];

      const tryExa = provider !== "you" && keys.exaApiKey;
      const tryYou = provider !== "exa" && keys.youApiKey;
      if (!tryExa && !tryYou) {
        throw new Error(provider === "exa" || provider === "auto" && !keys.youApiKey
          ? "web-search: missing web-tools.exa-api-key in pi-wt-settings.json"
          : "web-search: missing web-tools.you-api-key in pi-wt-settings.json");
      }

      if (tryExa) {
        try {
          const results = await searchExa(keys.exaApiKey!, params.query, count);
          if (results.length > 0 || provider === "exa") return formatResult(results, "exa");
        } catch (error) {
          errors.push(`exa: ${error instanceof Error ? error.message : String(error)}`);
          if (provider === "exa") throw new Error(errors.join("; "));
        }
      }
      if (tryYou) {
        try {
          return formatResult(await searchYou(keys.youApiKey!, params.query, count), "you");
        } catch (error) {
          errors.push(`you: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      throw new Error(`web-search: all providers failed (${errors.join("; ")})`);
    },

    renderCall(args, theme) {
      return new Text(
        theme.fg("toolTitle", theme.bold("search ")) + theme.fg("muted", String(args.query ?? "")),
        0, 0,
      );
    },
    renderResult(result, _options, theme) {
      const first = result.content[0];
      const text = first?.type === "text" ? first.text : "";
      const lines = text.split("\n").filter(Boolean).length;
      return new Text(theme.fg("success", "✓ ") + theme.fg("muted", `${lines} results`), 0, 0);
    },
  });
}

function formatResult(results: SearchResult[], provider: string) {
  const text = results.length === 0
    ? `No results (via ${provider}).`
    : results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join("\n");
  return {
    content: [{ type: "text", text } as const],
    details: { provider, results },
  };
}

import { UserMessageComponent, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { loadSettings } from "./settings.ts";

const BG_FILL_RE = /\x1b\[48;[0-9;]*m|\x1b\[(?:4[0-7]|10[0-7])m/g;
const OSC_START = "\x1b]133;A\x07";
const OSC_END = "\x1b]133;B\x07\x1b]133;C\x07";

const THEME_KEY = Symbol.for("@earendil-works/pi-coding-agent:theme");
interface ThemeLike { fg(color: string, text: string): string }
function liveTheme(): ThemeLike | undefined {
  return (globalThis as unknown as Record<symbol, ThemeLike | undefined>)[THEME_KEY];
}

const MARKER = "❯";
// Non-breaking spaces: Markdown strips the leading ordinary spaces of a paragraph's continuation lines.
const HANGING_INDENT = "  ";

// A line that starts a Markdown block (heading, list, quote, fence, table, indented code) must keep its first column.
const BLOCK_START = /^(?:\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|~~~|\|)|\s{4,}|\t)/;

function decorate(markdown: string): string {
  if (markdown.trim() === "") return markdown;
  const lines = markdown.split(/\r?\n/);
  if (lines.some((line) => BLOCK_START.test(line))) {
    return BLOCK_START.test(lines[0]!) ? markdown : [`${MARKER} ${lines[0]}`, ...lines.slice(1)].join("\n");
  }
  return lines.map((line, i) => (i === 0 ? `${MARKER} ${line}` : line === "" ? line : `${HANGING_INDENT}${line}`)).join("\n");
}

const OSC_RE = /\x1b\]133;[AB]\x07|\x1b\]133;C\x07/g;
const SGR_RE = /\x1b\[[0-9;]*m/g;

const PATCHED = Symbol.for("pi-wt:user-message-frame");

function fit(line: string, inner: number): string {
  // Cut to the inner width without an ellipsis, then pad. ANSI sequences are
  // kept whole; the base already fits the full width, so only the 2 border
  // cells are ever removed.
  const token = /(\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))|([^\x1b]+)/g;
  let out = "";
  let seen = 0;
  for (const match of line.matchAll(token)) {
    if (match[1]) { out += match[1]; continue; }
    for (const char of match[2]!) {
      if (seen >= inner) break;
      out += char;
      seen += 1;
    }
    if (seen >= inner) break;
  }
  // Wide characters count 2 cells; visibleWidth corrects the padding.
  return out + " ".repeat(Math.max(0, inner - visibleWidth(out)));
}

/**
 * Display-only frame around Pi's own user messages. Pi renders them with a
 * `userMessageBg` fill that theming alone cannot replace with a border, so the
 * prototype render is wrapped (same technique as pi-tidy): background fills are
 * stripped for transparency and the rows are boxed in a thin muted border.
 * Failures fall back to Pi's original render. The ❯ marker is drawn by the
 * markdown transformer and stays as the content's first line.
 */
export function registerUserMessage(pi: ExtensionAPI): { isEnabled(): boolean } {
  let enabled = true;

  const proto = UserMessageComponent.prototype as unknown as {
    render(width: number): string[];
    [PATCHED]?: boolean;
  };
  if (!proto[PATCHED]) {
    proto[PATCHED] = true;
    const original = proto.render;
    proto.render = function (width: number): string[] {
      const theme = liveTheme();
      if (!theme) return original.call(this, width);
      try {
        const stripped = original
          .call(this, width)
          .map((line) => line.replace(BG_FILL_RE, "").replace(OSC_RE, ""));
        // Drop Pi's blank padding rows so the frame hugs the text.
        let start = 0;
        let end = stripped.length;
        while (start < end && stripped[start]!.replace(SGR_RE, "").trim() === "") start++;
        while (end > start && stripped[end - 1]!.replace(SGR_RE, "").trim() === "") end--;
        const raw = stripped.slice(start, end);
        if (raw.length === 0) return raw;
        // Hug the content: the frame is only as wide as the longest row.
        // A full-width box exposes width mismatches as a skewed right border.
        const contentWidth = Math.max(1, ...raw.map((line) => visibleWidth(line)));
        const w = Math.min(Math.max(4, width), contentWidth + 2);
        const inner = w - 2;
        const border = (text: string) => theme.fg("borderMuted", text);
        const out = [border(`╭${"─".repeat(inner)}╮`)];
        for (const line of raw) out.push(`${border("│")}${fit(line, inner)}${border("│")}`);
        out.push(border(`╰${"─".repeat(inner)}╯`));
        out[0] = `${OSC_START}${out[0]}`;
        out[out.length - 1] = `${out[out.length - 1]}${OSC_END}`;
        return out;
      } catch {
        return original.call(this, width);
      }
    };
  }

  pi.on("session_start", (_event, ctx) => {
    enabled = loadSettings(ctx.cwd).settings.userMessage;
  });

  pi.registerMarkdownTransformer((markdown, context) => {
    if (!enabled || context.messageType !== "user") return markdown;
    return decorate(markdown);
  });

  return { isEnabled: () => enabled };
}

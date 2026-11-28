import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { loadSettings } from "./settings.ts";

const WIDGET_KEY = "wt-ui-editor-hint";
const LABEL = " Anh Khoa ❯ ";
const HINT = "/ commands · @ files · ! bash · esc interrupt";

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

function isPlainBorder(line: string): boolean {
  const plain = line.replace(ANSI, "");
  return plain.length > 0 && /^─+$/.test(plain);
}

type Paint = (text: string) => string;

class WtEditor extends CustomEditor {
  private readonly paint: Paint;

  constructor(
    tui: ConstructorParameters<typeof CustomEditor>[0],
    theme: ConstructorParameters<typeof CustomEditor>[1],
    kb: ConstructorParameters<typeof CustomEditor>[2],
    paint: Paint,
  ) {
    super(tui, theme, kb);
    this.paint = paint;
  }

  render(width: number): string[] {
    const inner = width - 2;
    // Render the base at the inner width: its lines already fit between the box walls,
    // so wrapping adds no truncation ellipsis of its own.
    const lines = super.render(inner);
    // Base shape is [top rule, ...content, bottom rule]. Only plain rules are replaced.
    // Borders that carry scroll indicators stay untouched.
    if (lines.length === 0 || !isPlainBorder(lines[0]!) || width < LABEL.length + 6) return super.render(width);
    const title = `\x1b[1m${this.paint(LABEL)}\x1b[22m`;
    const ruleLen = Math.max(0, inner - 1 - visibleWidth(LABEL));
    const top = this.paint("╭─") + title + this.paint("─".repeat(ruleLen) + "╮");
    const bottom = this.paint(`╰${"─".repeat(Math.max(0, inner))}╯`);
    // Drop the base bottom rule; the box draws its own. Any other trailing rule is content.
    const content = lines.slice(1);
    if (content.length > 0 && isPlainBorder(content[content.length - 1]!)) content.pop();
    const boxed = [truncateToWidth(top, width)];
    for (const line of content) {
      const body = truncateToWidth(line, inner);
      boxed.push(`${this.paint("│")}${body}${" ".repeat(Math.max(0, inner - visibleWidth(body)))}${this.paint("│")}`);
    }
    boxed.push(bottom);
    return boxed;
  }
}

export function registerPromptEditor(pi: ExtensionAPI): { isEnabled(): boolean } {
  let enabled = true;
  let requestRender: (() => void) | undefined;

  function install(ctx: ExtensionContext): void {
    if (ctx.mode !== "tui") return;
    ctx.ui.setEditorComponent((tui, theme, kb) => {
      requestRender = () => tui.requestRender();
      // The factory theme is an EditorTheme ({ borderColor, selectList }), not a full
      // Theme, so fg() is unavailable here. Accent is a fixed ANSI color instead.
      const paint: Paint = (text) => `\x1b[36m${text}\x1b[39m`;
      return new WtEditor(tui, theme, kb, paint);
    });
    ctx.ui.setWidget(
      WIDGET_KEY,
      (_tui, theme) => ({
        invalidate() {},
        render: (width: number) => [truncateToWidth(` ${theme.fg("dim", HINT)}`, width)],
      }),
      { placement: "belowEditor" },
    );
  }

  pi.on("session_start", (_event, ctx) => {
    enabled = loadSettings(ctx.cwd).settings.editor;
    if (enabled) install(ctx);
  });

  pi.on("session_shutdown", () => {
    requestRender = undefined;
  });

  return { isEnabled: () => enabled };
}

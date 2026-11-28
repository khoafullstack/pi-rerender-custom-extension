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
  private paint: Paint;

  constructor(tui: ConstructorParameters<typeof CustomEditor>[0], theme: ConstructorParameters<typeof CustomEditor>[1], kb: ConstructorParameters<typeof CustomEditor>[2]) {
    super(tui, theme, kb);
    const borderColor = (theme as { borderColor?: Paint }).borderColor;
    this.paint = typeof borderColor === "function" ? borderColor : (text) => text;
  }

  render(width: number): string[] {
    const lines = super.render(width);
    // Base shape is [top rule, ...content, bottom rule]. Only plain rules are replaced.
    // Borders that carry scroll indicators stay untouched.
    if (lines.length === 0 || !isPlainBorder(lines[0]!) || width < LABEL.length + 6) return lines;

    const inner = width - 2;
    const title = `\x1b[1m${this.paint(LABEL)}\x1b[22m`;
    const top = this.paint("╭─") + title + this.paint("─".repeat(Math.max(0, inner - visibleWidth(LABEL)))) + this.paint("╮");
    const bottom = this.paint(`╰${"─".repeat(Math.max(0, inner))}╯`);
    // Drop the base bottom rule; the box draws its own. Any other trailing rule is content.
    const content = lines.slice(1);
    if (content.length > 0 && isPlainBorder(content[content.length - 1]!)) content.pop();
    const boxed = [truncateToWidth(top, width, "")];
    for (const line of content) {
      boxed.push(truncateToWidth(`${this.paint("│")}${truncateToWidth(line, inner)}${" ".repeat(Math.max(0, inner - visibleWidth(line)))}${this.paint("│")}`, width, ""));
    }
    boxed.push(truncateToWidth(bottom, width, ""));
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
      return new WtEditor(tui, theme, kb);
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

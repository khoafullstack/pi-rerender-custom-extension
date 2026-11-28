import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, SelectList, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { CustomEditor } from "@earendil-works/pi-coding-agent";
import { loadSettings } from "./settings.ts";

interface PickerItem {
  value: string;
  label: string;
  description?: string;
}

interface PickerTheme {
  selectedPrefix(text: string): string;
  selectedText(text: string): string;
  description(text: string): string;
  scrollInfo(text: string): string;
  noMatch(text: string): string;
}

function pickerTheme(ctx: ExtensionContext): PickerTheme {
  const fg = (color: string, text: string) => ctx.ui.theme.fg(color as never, text);
  return {
    selectedPrefix: (t) => fg("accent", t),
    selectedText: (t) => fg("accent", t),
    description: (t) => fg("muted", t),
    scrollInfo: (t) => fg("dim", t),
    noMatch: (t) => fg("warning", t),
  };
}

// Built-in slash commands (Pi 1.7). pi.getCommands() only returns extension
// commands, templates and skills, so built-ins are listed here and merged below.
const BUILTIN_COMMANDS: PickerItem[] = [
  { value: "/settings ", label: "/settings", description: "Open settings" },
  { value: "/model ", label: "/model", description: "Select a model" },
  { value: "/thinking ", label: "/thinking", description: "Set the thinking level" },
  { value: "/scoped-models ", label: "/scoped-models", description: "Configure the models used by interactive cycling" },
  { value: "/login ", label: "/login", description: "Add provider authentication" },
  { value: "/logout ", label: "/logout", description: "Remove provider authentication" },
  { value: "/new ", label: "/new", description: "Start a new session" },
  { value: "/resume ", label: "/resume", description: "Resume another session" },
  { value: "/name ", label: "/name", description: "Set the session display name" },
  { value: "/session ", label: "/session", description: "Show current session information and statistics" },
  { value: "/tree ", label: "/tree", description: "Navigate the session tree" },
  { value: "/fork ", label: "/fork", description: "Create a new session from an earlier user message" },
  { value: "/clone ", label: "/clone", description: "Duplicate the current session at its current position" },
  { value: "/compact ", label: "/compact", description: "Compact the current context" },
  { value: "/import ", label: "/import", description: "Import a JSONL session" },
  { value: "/copy ", label: "/copy", description: "Copy the last assistant message" },
  { value: "/export ", label: "/export", description: "Export the session as HTML or JSONL" },
  { value: "/share ", label: "/share", description: "Upload the session and return a viewer link" },
  { value: "/bug ", label: "/bug", description: "Prepare a private bug report for the Pi developers" },
  { value: "/trust ", label: "/trust", description: "Save a project trust decision for future Pi processes" },
  { value: "/mcp ", label: "/mcp", description: "Manage MCP servers" },
  { value: "/reload ", label: "/reload", description: "Reload keybindings, extensions, skills, templates, themes, and context files" },
  { value: "/hotkeys ", label: "/hotkeys", description: "Show active keyboard shortcuts" },
  { value: "/changelog ", label: "/changelog", description: "Show changelog entries" },
  { value: "/quit ", label: "/quit", description: "Quit Pi" },
];

async function commandItems(pi: ExtensionAPI): Promise<PickerItem[]> {
  const seen = new Set<string>();
  const out: PickerItem[] = [];
  try {
    const commands = pi.getCommands() as { name: string; description?: string }[];
    for (const c of commands) {
      const label = c.name.startsWith("/") || c.name.startsWith("skill:") ? c.name : `/${c.name}`;
      if (seen.has(label)) continue;
      seen.add(label);
      out.push({ value: `${label} `, label, description: c.description });
    }
  } catch { /* extension commands unavailable */ }
  for (const builtin of BUILTIN_COMMANDS) {
    if (seen.has(builtin.label)) continue;
    seen.add(builtin.label);
    out.push(builtin);
  }
  return out;
}

async function fileItems(pi: ExtensionAPI, cwd: string, query: string): Promise<PickerItem[]> {
  try {
    const res = await pi.exec("find", [".", "-maxdepth", "3", "-not", "-path", "*/node_modules*", "-not", "-path", "./.git*"], { cwd });
    if (res.code !== 0) return [];
    const q = query.toLowerCase();
    return res.stdout.split("\n").map((f) => f.trim()).filter((f) => f && f !== ".")
      .filter((f) => !q || f.toLowerCase().includes(q)).slice(0, 100)
      .map((f) => ({ value: `@${f} `, label: `@${f}` }));
  } catch {
    return [];
  }
}

/** Centered single-choice overlay. Resolves with the picked value or undefined on cancel.
 * `onBackspaceEmpty` fires when the user hits backspace with an empty filter, so the
 * caller can also remove the trigger character left in the editor. */
function pickCentered(ctx: ExtensionContext, title: string, trigger: "/" | "@", items: PickerItem[],
  onBackspaceEmpty?: () => void): Promise<string | undefined> {
  return ctx.ui.custom<string | undefined>((tui, _theme, _keys, done) => {
    const list = new SelectList(
      items.map((item) => ({ value: item.label, description: item.description })),
      12, pickerTheme(ctx),
    );
    let query = "";
    let finished = false;
    const finish = (value: string | undefined) => {
      if (finished) return;
      finished = true;
      done(value);
    };
    return {
      render(width: number): string[] {
        const inner = Math.max(10, width - 4);
        // Top border: ╭─ <title> ─…╮ fills the full width exactly.
        const head = `╭─ ${title} ─`;
        const out = [head + "─".repeat(Math.max(0, width - visibleWidth(head) - 1)) + "╮"];
        for (const line of list.render(inner)) {
          out.push(`│ ${truncateToWidth(line, inner)}${" ".repeat(Math.max(0, inner - visibleWidth(line)))} │`);
        }
        out.push(`╰${"─".repeat(Math.max(0, width - 2))}╯`);
        if (query) out.push(`/${query}`);
        out.push("↑↓ move · Enter select · Esc cancel");
        return out;
      },
      invalidate() { list.invalidate(); },
      handleInput(data: string): void {
        if (matchesKey(data, "escape")) return finish(undefined);
        if (matchesKey(data, "enter")) {
          const current = (list as unknown as { filteredItems: { value: string }[]; selectedIndex: number });
          const picked = current.filteredItems[current.selectedIndex];
          if (picked) {
            const found = items.find((item) => item.label === picked.value);
            return finish(found ? found.value : picked.value);
          }
          return finish(undefined);
        }
        if (data === "\x7f" || data === "\b") {
          if (query === "") {
            onBackspaceEmpty?.();
            return finish(undefined);
          }
          query = query.slice(0, -1);
        } else if (matchesKey(data, "up")) {
          list.setSelectedIndex((list as unknown as { selectedIndex: number }).selectedIndex - 1);
        } else if (matchesKey(data, "down")) {
          list.setSelectedIndex((list as unknown as { selectedIndex: number }).selectedIndex + 1);
        } else if (data.length === 1 && data >= " " && data !== "\x7f") {
          query += data;
        } else {
          return;
        }
        if (data.length === 1 || data === "\x7f" || data === "\b") {
          // Pi's list matches from the start, so include the trigger in the filter.
          list.setFilter(`${trigger}/${query}`);
        }
        tui.requestRender();
      },
    };
  }, { overlay: true, overlayOptions: { width: "85%", anchor: "center" } });
}

export function currentToken(editor: { getText(): string }): { trigger: "/" | "@"; query: string } | undefined {
  const text = editor.getText();
  const slash = /(?:^|\n)\/([a-zA-Z0-9_-]*)$/.exec(text);
  if (slash) return { trigger: "/", query: slash[1] ?? "" };
  const at = /(?:^|\s)@([^\s]*)$/.exec(text);
  if (at) return { trigger: "@", query: at[1] ?? "" };
  return undefined;
}

export function replaceToken(editor: { getText(): string; setText(text: string): void }, value: string, trigger: "/" | "@"): void {
  const text = editor.getText();
  if (trigger === "/") {
    editor.setText(text.replace(/(?:^|\n)\/[a-zA-Z0-9_-]*$/, (m) => m[0] === "\n" ? `\n${value}` : value));
  } else {
    editor.setText(text.replace(/(?:^|\s)@[^\s]*$/, (m) => m[0] === " " ? ` ${value}` : value));
  }
}

/**
 * When `centeredPicker` is on, `/` and `@` open a centered overlay instead of
 * Pi's inline autocomplete list. The overlay shows the same items with names
 * plus descriptions; picking inserts the value back into the editor.
 */
export function installCenteredPicker(
  pi: ExtensionAPI,
  editor: CustomEditor & { tryTriggerAutocomplete?(): void },
  ctx: ExtensionContext,
): void {
  let opening = false;
  const base = editor.tryTriggerAutocomplete?.bind(editor);
  editor.tryTriggerAutocomplete = () => {
    let enabled = false;
    try { enabled = loadSettings(ctx.cwd).settings.centeredPicker; } catch { /* defaults */ }
    if (!enabled || opening) {
      base?.();
      return;
    }
    const token = currentToken(editor);
    if (!token) {
      base?.();
      return;
    }
    opening = true;
    void (async () => {
      try {
        const items = token.trigger === "/"
          ? await commandItems(pi)
          : await fileItems(pi, ctx.cwd, token.query);
        if (items.length === 0) {
          base?.();
          return;
        }
        const picked = await pickCentered(ctx, token.trigger === "/" ? "Commands" : "Files", token.trigger, items, () => {
          // Backspace on an empty filter: also remove the trigger left in the editor.
          const text = editor.getText();
          if (token.trigger === "/") editor.setText(text.replace(/(?:^|\n)\/$/, (m) => m[0] === "\n" ? "\n" : ""));
          else editor.setText(text.replace(/(?:^|\s)@$/, (m) => m[0] === " " ? " " : ""));
        });
        if (picked !== undefined) replaceToken(editor, picked, token.trigger);
      } catch {
        base?.();
      } finally {
        opening = false;
      }
    })();
  };
}

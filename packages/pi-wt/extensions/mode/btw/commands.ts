import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, Text } from "@earendil-works/pi-tui";
import { BtwOverlay } from "./overlay.ts";
import { BtwSession } from "./session.ts";

export function registerBtw(pi: ExtensionAPI, options: { thread?: BtwSession } = {}): BtwSession {
  const thread = options.thread ?? new BtwSession(pi);
  const overlay = new BtwOverlay(thread);
  let stopInput: (() => void) | undefined;
  const clearUI = () => { stopInput?.(); stopInput = undefined; overlay.dismiss(); };
  const setup = async (ctx: ExtensionContext) => {
    clearUI();
    const generation = thread.generation;
    await thread.restore(ctx);
    if (generation !== thread.generation) return;
    if (ctx.mode !== "tui") return;
    // A raw listener avoids mutating Pi's registered shortcuts.
    stopInput = ctx.ui.onTerminalInput(data => {
      if (!matchesKey(data, "ctrl+alt+b")) return;
      overlay.toggle(ctx);
      return { consume: true };
    });
  };
  pi.registerShortcut("ctrl+alt+b", {
    description: "wt-btw: toggle focus between side thread and main editor",
    handler: ctx => { overlay.toggle(ctx); },
  });
  pi.on("session_start", async (_event, ctx) => { await setup(ctx); });
  pi.on("session_tree", async (_event, ctx) => { await setup(ctx); });
  pi.on("session_shutdown", async () => { clearUI(); await thread.dispose(); });
  pi.registerMessageRenderer("wt-btw-note", (message, _options, theme) =>
    new Text(theme.fg("accent", "BTW\n") + (typeof message.content === "string" ? message.content : ""), 0, 0));

  pi.registerCommand("btw", {
    description: "Side conversation with main-session context; [question]",
    handler: async (args, ctx) => {
      const question = args.trim();
      if (!question) throw new Error("btw: provide a question");
      if (ctx.mode === "tui") overlay.show(ctx);
      await thread.prompt(question, ctx);
    },
  });
  return thread;
}

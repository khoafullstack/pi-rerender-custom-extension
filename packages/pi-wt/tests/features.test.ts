import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createAgentSession, initTheme, ModelRegistry, ModelRuntime, SessionManager,
  type AgentSession, type AgentSessionEvent, type CreateAgentSessionOptions,
  type ExtensionAPI, type ExtensionCommandContext, type ExtensionToolContext,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { createAssistantMessageEventStream, getCurrentTools, type Api, type AssistantMessage, type Model } from "@earendil-works/pi-ai";
import { registerBtw } from "../extensions/mode/btw/commands.ts";
import { BtwOverlayComponent } from "../extensions/mode/btw/overlay.ts";
import { BtwSession, btwResourceLoader } from "../extensions/mode/btw/session.ts";
import { restoreThread } from "../extensions/mode/btw/state.ts";
import { visibleWidth } from "@earendil-works/pi-tui";

const usage = { input: 10, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 13,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const model: Model<Api> = { id: "test-model", provider: "wt-test", api: "openai-completions", name: "Test",
  baseUrl: "http://localhost", reasoning: false, input: ["text"], contextWindow: 32_000, maxTokens: 8192,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
function answer(text = "side answer"): AssistantMessage {
  return { role: "assistant", api: model.api, provider: model.provider, model: model.id,
    content: [{ type: "text", text }], usage, stopReason: "stop", timestamp: Date.now() };
}
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}
function host() {
  const manager = SessionManager.inMemory();
  const commands = new Map<string, Parameters<ExtensionAPI["registerCommand"]>[1]>();
  const tools = new Map<string, ToolDefinition<any, any>>();
  const events = new Map<string, ((event: any, ctx: any) => any)[]>();
  const notes: any[] = [], sent: any[] = [], notifications: string[] = [];
  const pi = {
    on: (name: string, callback: (event: any, ctx: any) => any) => { events.set(name, [...events.get(name) ?? [], callback]); return () => {}; },
    registerCommand: (name: string, command: Parameters<ExtensionAPI["registerCommand"]>[1]) => commands.set(name, command),
    registerTool: (tool: ToolDefinition<any, any>) => tools.set(tool.name, tool),
    registerShortcut: () => {}, registerMessageRenderer: () => {},
    appendEntry: (type: string, data: unknown) => manager.appendCustomEntry(type, data),
    sendMessage: (message: any, options: any) => { notes.push({ message, options }); manager.appendCustomMessageEntry(message.customType, message.content, true); },
    sendUserMessage: (content: unknown, options: unknown) => sent.push({ content, options }),
    getThinkingLevel: () => "medium",
  } as unknown as ExtensionAPI;
  const registry = {
    runtime: { streamSimple: () => {} },
    find: (provider: string, id: string) => provider === model.provider && id === model.id ? model : undefined,
    getAvailable: () => [model], hasConfiguredAuth: (selected: Model<Api>) => selected.id === model.id,
  };
  const ctx = {
    cwd: process.cwd(), sessionManager: manager, model, modelRegistry: registry, mode: "print", hasUI: false,
    thinkingLevel: "medium", signal: undefined, isIdle: () => true, isProjectTrusted: () => false,
    getSystemPrompt: () => "Parent prompt\n<cwd>\nold cwd\n</cwd>",
    ui: { notify: (message: string) => notifications.push(message), confirm: async () => false, select: async () => undefined },
  } as unknown as ExtensionCommandContext & ExtensionToolContext;
  return { pi, ctx, manager, commands, tools, events, notes, sent, notifications,
    emit: async (name: string) => { for (const callback of events.get(name) ?? []) await callback({ type: name }, ctx); },
  };
}
function fakeChildren(onPrompt?: (question: string) => Promise<void>) {
  const options: CreateAgentSessionOptions[] = [];
  const children: { disposed: boolean; aborted: boolean; messages: any[] }[] = [];
  let active = 0, maxActive = 0;
  const create = async (input: CreateAgentSessionOptions) => {
    options.push(input);
    const child = { disposed: false, aborted: false, messages: [...input.sessionManager!.buildSessionContext().messages] };
    children.push(child);
    let listen: ((event: AgentSessionEvent) => void) | undefined;
    const session = {
      messages: child.messages,
      subscribe: (callback: (event: AgentSessionEvent) => void) => { listen = callback; return () => { listen = undefined; }; },
      prompt: async (question: string) => {
        active++; maxActive = Math.max(active, maxActive);
        try {
          child.messages.push({ role: "user", content: question, timestamp: Date.now() });
          listen?.({ type: "message_update", message: answer("streaming"), assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "streaming", partial: answer("streaming") } });
          await onPrompt?.(question);
          child.messages.push(answer(question));
        } finally { active--; }
      },
      abort: async () => { child.aborted = true; },
      dispose: () => { child.disposed = true; },
    } as unknown as AgentSession;
    return { session };
  };
  return { create, options, children, maxActive: () => maxActive };
}

test("side prompts serialize, seed a fresh child per question and never touch main state", async () => {
  const h = host(), child = fakeChildren(async () => { await Promise.resolve(); });
  h.ctx.mode = "tui";
  h.manager.appendMessage({ role: "user", content: "main task", timestamp: 0 });
  const thread = new BtwSession(h.pi, child.create);
  const replies = await Promise.all([thread.prompt("one", h.ctx), thread.prompt("two", h.ctx)]);
  assert.deepEqual(replies, ["one", "two"]);
  assert.equal(child.maxActive(), 1);
  assert.equal(child.children.length, 2, "each question gets its own child");
  assert.equal(thread.busy, false); assert.equal(thread.state.exchanges.length, 2);
  assert.equal(h.notes.length, 0, "TUI answers render in the overlay, not as notes");
  assert.deepEqual(child.options[0].tools, ["read", "grep", "find", "ls"]);
  assert.equal(child.options[0].resourceLoader!.getExtensions().extensions.length, 0);
  assert.match(JSON.stringify(child.children[0].messages), /main task/);
  assert.ok(child.children.every(entry => entry.disposed), "transient children are disposed after answering");
  await thread.dispose(); await thread.dispose();
});

test("completed exchanges restore and non-TUI replies produce visible notes", async () => {
  const h = host(), child = fakeChildren();
  const thread = new BtwSession(h.pi, child.create);
  h.ctx.mode = "tui";
  await thread.prompt("side task", h.ctx);
  assert.equal(h.notes.length, 0, "TUI answers render in the overlay, not as notes");
  assert.equal(restoreThread(h.manager.getBranch()).exchanges.length, 1);
  await thread.restore(h.ctx);
  assert.equal(thread.state.exchanges.length, 1);
  h.ctx.isIdle = () => false;
  h.ctx.mode = "print";
  await thread.prompt("follow-up", h.ctx);
  assert.equal(h.notes.length, 1);
  assert.equal(h.notes[0].options.deliverAs, "followUp");
  await thread.dispose();
});

test("generation guard drops in-flight and queued replies after abort", async () => {
  const h = host(), entered = deferred(), gate = deferred();
  const child = fakeChildren(async () => { entered.resolve(); await gate.promise; });
  h.ctx.mode = "tui";
  const thread = new BtwSession(h.pi, child.create);
  const first = thread.prompt("old", h.ctx), queued = thread.prompt("queued", h.ctx);
  const settled = Promise.allSettled([first, queued]);
  await entered.promise; await thread.abort(); gate.resolve();
  const result = await settled;
  assert.ok(result.every(item => item.status === "rejected"));
  assert.equal(thread.state.exchanges.length, 0);
  assert.equal(restoreThread(h.manager.getBranch()).exchanges.length, 0);
});

test("btw command requires a question and restores history on setup", async () => {
  const h = host(), child = fakeChildren(), thread = new BtwSession(h.pi, child.create);
  registerBtw(h.pi, { thread });
  await assert.rejects(h.commands.get("btw")!.handler("", h.ctx), /provide a question/);
  await h.commands.get("btw")!.handler("question", h.ctx);
  assert.equal(thread.state.exchanges.length, 1);
  await thread.restore(h.ctx);
  assert.equal(thread.state.exchanges.length, 1);
  await h.emit("session_shutdown"); await h.emit("session_shutdown");
});

test("session setup cannot recreate terminal listeners after shutdown during cleanup", async () => {
  const h = host(), thread = new BtwSession(h.pi), entered = deferred(), gate = deferred();
  let attached = false;
  h.ctx.mode = "tui";
  h.ctx.ui.onTerminalInput = () => { attached = true; return () => {}; };
  thread.restore = async () => { thread.generation++; entered.resolve(); await gate.promise; };
  registerBtw(h.pi, { thread });
  const setup = h.emit("session_start");
  await entered.promise; await h.emit("session_shutdown"); gate.resolve(); await setup;
  assert.equal(attached, false);
});

test("resource loader strips parent paths and declares read-only capabilities", () => {
  const loader = btwResourceLoader("parent\n<cwd>old</cwd>\nCurrent date: old");
  assert.doesNotMatch(loader.getSystemPrompt()!, /old/); assert.match(loader.getSystemPrompt()!, /btw_capabilities/);
});

test("overlay Esc aborts a busy thread before dismissing; focus is delegated to composer", async () => {
  const h = host(), thread = new BtwSession(h.pi);
  let closed = 0, aborted = 0;
  thread.pending = 1;
  thread.abort = async () => { aborted++; thread.pending = 0; };
  // Rendering uses the actual Pi theme in the integration smoke test; input needs no terminal.
  const component = new BtwOverlayComponent({ requestRender: () => {} } as any,
    { fg: (_color: string, text: string) => text } as any, thread, () => {}, () => { closed++; }, "ctrl+alt+b", () => {});
  component.focused = true; assert.equal(component.focused, true);
  component.handleInput("\x1b"); assert.equal(aborted, 1); assert.equal(closed, 0);
  component.handleInput("\x1b"); assert.equal(closed, 1); component.dispose();
});

test("overlay shows only the latest answer within viewport bounds", () => {
  initTheme("dark", false);
  const h = host(), thread = new BtwSession(h.pi);
  thread.state.exchanges.push(
    { question: "first", answer: answer("old answer") },
    { question: "second", answer: answer("new answer") },
  );
  const component = new BtwOverlayComponent({ requestRender: () => {}, terminal: { rows: 30 } } as any,
    { fg: (_color: string, text: string) => text } as any, thread, () => {}, () => {}, "ctrl+alt+b", () => {});
  component.focused = true;
  for (const width of [25, 60, 100]) {
    const lines = component.render(width);
    const text = lines.join("\n");
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    assert.match(text, /new answer/);
    assert.doesNotMatch(text, /old answer/);
  }
  component.dispose();
});

test("overlay keeps a constant height and scrolls long answers with position markers", () => {
  initTheme("dark", false);
  const h = host(), thread = new BtwSession(h.pi);
  const component = new BtwOverlayComponent({ requestRender: () => {}, terminal: { rows: 30 } } as any,
    { fg: (_color: string, text: string) => text } as any, thread, () => {}, () => {}, "ctrl+alt+b", () => {});
  const short = component.render(60);
  assert.doesNotMatch(short.at(-1)!, /↑/);
  thread.liveText = Array.from({ length: 80 }, (_, i) => `line ${i}`).join("\n\n");
  const bottom = component.render(60);
  assert.equal(bottom.length, short.length);
  assert.match(bottom.join("\n"), /line 79/);
  assert.match(bottom.at(-1)!, /↓0/);
  component.handleInput("\x1b[5~");
  const scrolled = component.render(60);
  assert.equal(scrolled.length, short.length);
  assert.doesNotMatch(scrolled.join("\n"), /line 79/);
  assert.match(scrolled.at(-1)!, /↓[1-9]/);
  component.handleInput("\x1b[6~");
  assert.match(component.render(60).join("\n"), /line 79/);
  component.dispose();
});

test("real Pi SDK child declares only read tools, loads no extensions and preserves parent context", async () => {
  const root = await mkdtemp(join(tmpdir(), "wt-sdk-"));
  const h = host(); h.ctx.mode = "tui"; h.ctx.cwd = root;
  h.manager.appendMessage({ role: "user", content: "main context", timestamp: 0 });
  const runtime = await ModelRuntime.create({ authPath: join(root, "auth.json"), modelsPath: null, refreshOnCreate: false });
  const declarations: string[][] = [];
  runtime.registerProvider(model.provider, {
    baseUrl: model.baseUrl, apiKey: "test-only", api: model.api,
    models: [{ id: model.id, name: model.name, reasoning: false, input: ["text"], cost: model.cost, contextWindow: model.contextWindow, maxTokens: model.maxTokens }],
    streamSimple: (selected, context) => {
      declarations.push(getCurrentTools(context.messages).map(tool => tool.name).sort());
      const stream = createAssistantMessageEventStream();
      const response = { ...answer(), api: selected.api, provider: selected.provider, model: selected.id };
      stream.push({ type: "start", partial: response });
      stream.push({ type: "done", reason: "stop", message: response }); stream.end(); return stream;
    },
  });
  h.ctx.modelRegistry = new ModelRegistry(runtime); h.ctx.model = h.ctx.modelRegistry.find(model.provider, model.id)!;
  let child: AgentSession | undefined;
  const thread = new BtwSession(h.pi, async options => {
    const result = await createAgentSession(options); child = result.session;
    assert.equal(result.extensionsResult.extensions.length, 0);
    return result;
  });
  try {
    await thread.prompt("side question", h.ctx);
    assert.deepEqual(child!.getActiveToolNames().sort(), ["find", "grep", "ls", "read"]);
    assert.deepEqual(declarations, [["find", "grep", "ls", "read"]]);
    assert.equal(thread.state.exchanges.length, 1);
  } finally { await thread.dispose(); await rm(root, { recursive: true, force: true }); }
});

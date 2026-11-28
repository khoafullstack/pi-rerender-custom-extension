import {
  buildSessionContext, createAgentSession, createExtensionRuntime, convertToLlm, SessionManager, SettingsManager,
  type AgentSession, type AgentSessionEvent, type CreateAgentSessionOptions, type ExtensionAPI,
  type ExtensionContext, type ModelRuntime, type ResourceLoader,
} from "@earendil-works/pi-coding-agent";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { answerText, emptyThread, restoreFromContext, type ThreadState } from "./state.ts";

export const readonlyTools = ["read", "grep", "find", "ls"];
export function btwResourceLoader(parentPrompt: string): ResourceLoader {
  const prompt = parentPrompt.replace(/<(?:cwd|date)>[\s\S]*?<\/(?:cwd|date)>\s*/g, "")
    .replace(/\nCurrent (?:date(?: and time)?|working directory):[^\n]*/g, "");
  const systemPrompt = `${prompt}\n\nYou are in an independent BTW side conversation. `
    + "Earlier messages are background from the main session. "
    + "Answer the user's side questions; do not continue the main agent's task. "
    + "Only the following capabilities are available, regardless of tools mentioned in inherited instructions.\n"
    + "<btw_capabilities>\nTools: read, grep, find, ls. Read-only access; no shell, edits, writes, advisor, MCP or delegation.\n</btw_capabilities>";
  const extensions = { extensions: [], errors: [], runtime: createExtensionRuntime() };
  return {
    getExtensions: () => extensions,
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => systemPrompt,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
}

/** Pi 1.1.0's compatibility registry wraps this runtime privately (verified against installed SDK).
 * Sharing it preserves custom providers, virtual models and runtime-only credentials.
 * Fail explicitly on incompatible hosts instead of creating an unauthenticated parallel runtime.
 */
export function parentModelRuntime(ctx: ExtensionContext): ModelRuntime {
  const runtime = (ctx.modelRegistry as unknown as { runtime?: ModelRuntime }).runtime;
  if (!runtime || typeof runtime.streamSimple !== "function") {
    throw new Error("wt-btw: this Pi version does not expose the registry runtime required by the sub-session (tested with Pi 1.1.0)");
  }
  return runtime;
}

type CreateSession = (options: CreateAgentSessionOptions) => Promise<{ session: AgentSession }>;
export class BtwSession {
  state: ThreadState = emptyThread();
  liveText = "";
  currentQuestion = "";
  thinking = "";
  activity = "";
  error = "";
  pending = 0;
  generation = 0;
  private unsubscribe?: () => void;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private lifetime = new AbortController();
  private pi: ExtensionAPI;
  private createSession: CreateSession;

  constructor(pi: ExtensionAPI, createSession: CreateSession = createAgentSession) {
    this.pi = pi;
    this.createSession = createSession;
  }
  get busy(): boolean { return this.pending > 0; }
  get signal(): AbortSignal { return this.lifetime.signal; }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private changed(): void { for (const listener of this.listeners) listener(); }
  private clearLive(): void { this.liveText = ""; this.currentQuestion = ""; this.thinking = ""; this.activity = ""; }

  /** Synchronously invalidates queued work before waiting for the old child to stop. */
  async dispose(): Promise<void> {
    this.generation++;
    this.lifetime.abort();
    this.lifetime = new AbortController();
    this.pending = 0;
    this.queue = Promise.resolve();
    this.unsubscribe?.(); this.unsubscribe = undefined;
    this.clearLive(); this.changed();
  }
  async restore(ctx: ExtensionContext): Promise<void> {
    this.state = restoreFromContext(ctx);
    this.error = "";
    await this.dispose();
  }
  async abort(): Promise<void> {
    // Cancel queued prompts too. History stays visible; the next question starts fresh.
    await this.dispose();
  }

  /** Each question gets a fresh child seeded from the current main context; nothing is reused. */
  private async askOnce(ctx: ExtensionContext, question: string, generation: number): Promise<string> {
    const manager = SessionManager.inMemory(ctx.cwd);
    // Child owns its prompt and declarations. Never inherit the parent's system/tool loadout.
    for (const message of convertToLlm(buildSessionContext(ctx.sessionManager.getBranch(), ctx.sessionManager.getLeafId()).messages)) {
      if (message.role !== "system") manager.appendMessage(message);
    }
    manager.appendMessage({ role: "user", content: "Background ends here. The following is the independent BTW thread.", timestamp: Date.now() });
    const model = ctx.model;
    if (!model) throw new Error("wt-btw: no main model");
    manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "Understood. I will answer only the BTW side question." }],
      api: model.api, provider: model.provider, model: model.id, stopReason: "stop", timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
    const { session } = await this.createSession({
      cwd: ctx.cwd, sessionManager: manager, model, modelRuntime: parentModelRuntime(ctx),
      thinkingLevel: ctx.thinkingLevel ?? this.pi.getThinkingLevel(),
      tools: [...readonlyTools],
      resourceLoader: btwResourceLoader(ctx.getSystemPrompt()),
      settingsManager: SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false } }),
    });
    if (generation !== this.generation) {
      try { await session.abort(); } finally { session.dispose(); }
      throw new Error("wt-btw: prompt cancelled");
    }
    try {
      this.unsubscribe = session.subscribe(event => { if (generation === this.generation) this.onEvent(event); });
      const start = session.messages.length;
      await session.prompt(question, { source: "extension", expandPromptTemplates: false });
      if (generation !== this.generation) throw new Error("wt-btw: prompt cancelled");
      const answer = session.messages.slice(start).filter((message): message is AssistantMessage => message.role === "assistant").at(-1);
      if (!answer || answer.stopReason === "error" || answer.stopReason === "aborted") {
        throw new Error(answer?.errorMessage || "wt-btw: no answer returned");
      }
      const text = answerText(answer);
      if (!text.trim()) throw new Error("wt-btw: model returned no text");
      // Persist a standalone answer, without tool calls/signatures tied to the transient child.
      const saved: AssistantMessage = { ...answer, content: [{ type: "text", text }], stopReason: "stop" };
      this.pi.appendEntry("wt-btw-thread-entry", { question, answer: saved });
      this.state.exchanges.push({ question, answer: saved });
      if (ctx.mode !== "tui") {
        this.pi.sendMessage({ customType: "wt-btw-note", content: `You: ${question}\n\nBTW: ${text}`, display: true },
          ctx.isIdle() ? undefined : { deliverAs: "followUp" });
      }
      return text;
    } finally {
      this.unsubscribe?.(); this.unsubscribe = undefined;
      try { await session.abort(); } finally { session.dispose(); }
    }
  }

  private onEvent(event: AgentSessionEvent): void {
    if (event.type === "message_update" && event.message.role === "assistant") {
      this.liveText = answerText(event.message);
      this.thinking = event.message.content.filter(block => block.type === "thinking").map(block => block.thinking).join("\n");
    } else if (event.type === "tool_execution_start") this.activity = `Reading: ${event.toolName}`;
    else if (event.type === "tool_execution_end") this.activity = event.isError ? `${event.toolName}: failed` : `${event.toolName}: done`;
    else if (event.type === "compaction_start") this.activity = "Compacting side thread…";
    this.changed();
  }

  prompt(question: string, ctx: ExtensionContext): Promise<string> {
    if (!question.trim()) return Promise.reject(new Error("wt-btw: question must not be empty"));
    const generation = this.generation;
    this.pending++;
    this.error = "";
    this.changed();
    const work = this.queue.then(async () => {
      if (generation !== this.generation) throw new Error("wt-btw: prompt cancelled");
      this.clearLive(); this.currentQuestion = question; this.changed();
      try {
        return await this.askOnce(ctx, question, generation);
      } catch (error) {
        if (generation === this.generation) {
          this.error = error instanceof Error ? error.message : String(error);
        }
        throw error;
      } finally {
        if (generation === this.generation) {
          this.pending--; this.clearLive(); this.changed();
        }
      }
    });
    this.queue = work.catch(() => {});
    return work;
  }
}

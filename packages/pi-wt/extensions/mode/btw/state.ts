import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import type { AssistantMessage } from "@earendil-works/pi-ai";

export interface Exchange { question: string; answer: AssistantMessage }
export interface ThreadState { exchanges: Exchange[] }
export function emptyThread(): ThreadState { return { exchanges: [] }; }

function exchange(value: unknown): value is Exchange {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<Exchange>;
  return typeof data.question === "string" && !!data.answer && data.answer.role === "assistant"
    && typeof data.answer.api === "string" && typeof data.answer.provider === "string" && typeof data.answer.model === "string"
    && typeof data.answer.timestamp === "number" && Number.isFinite(data.answer.timestamp)
    && !!data.answer.usage && typeof data.answer.usage.totalTokens === "number"
    && Array.isArray(data.answer.content) && data.answer.content.every(block =>
      !!block && typeof block === "object" && (block.type === "text" && typeof block.text === "string"
        || block.type === "thinking" && typeof block.thinking === "string"));
}

/** Only completed exchanges are kept, so a restored overlay shows prior answers. */
export function restoreThread(entries: SessionEntry[]): ThreadState {
  const state = emptyThread();
  for (const entry of entries) {
    if (entry.type !== "custom") continue;
    if (entry.customType === "wt-btw-thread-entry" && exchange(entry.data)) {
      state.exchanges.push(entry.data);
    }
  }
  return state;
}

export function answerText(answer: AssistantMessage): string {
  return answer.content.filter(block => block.type === "text").map(block => block.text).join("\n");
}
export function threadText(state: ThreadState): string {
  return state.exchanges.map(turn => `You: ${turn.question}\n\nBTW: ${answerText(turn.answer)}`).join("\n\n");
}
export function restoreFromContext(ctx: ExtensionContext): ThreadState { return restoreThread(ctx.sessionManager.getBranch()); }

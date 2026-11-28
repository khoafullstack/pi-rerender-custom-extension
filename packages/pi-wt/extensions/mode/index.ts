import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBtw } from "./btw/commands.ts";

export function registerMode(pi: ExtensionAPI) {
  registerBtw(pi);
}

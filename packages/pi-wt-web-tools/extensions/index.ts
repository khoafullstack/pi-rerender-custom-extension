import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerWebFetch } from "./fetch.ts";
import { registerWebSearch } from "./search.ts";

export default function (pi: ExtensionAPI) {
  registerWebSearch(pi);
  registerWebFetch(pi);
}

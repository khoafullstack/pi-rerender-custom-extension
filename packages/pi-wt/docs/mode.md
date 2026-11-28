# pi-wt BTW

A side conversation with main-session context in [pi-wt](../README.md) for the [Pi coding agent](https://pi.dev).

```sh
pi -e ./packages/pi-wt
# or install permanently
pi install ./packages/pi-wt
```

Tested with Pi 1.1.0. Sources load directly through Pi; no build step.

## Use

| Action | How |
| --- | --- |
| Ask | `/btw <question>` (TUI: opens the overlay; other hosts require an inline question) |
| Focus | `Ctrl+Alt+B` toggles between the overlay and the main editor |

Each question gets a fresh child session seeded from the current main-session context.
It uses the main model and thinking level — no separate configuration.
The child has only `read`, `grep`, `find` and `ls`; it loads no extensions, skills,
prompt templates or AGENTS files. It inherits the parent's system instructions
with an explicit read-only capability block.

Prompts are queued and can run while the main agent is working. The overlay is a
fully bordered box at 90% of the terminal height. In it, Enter submits, Page Up/Down
scroll long answers (the bottom border shows how many lines are hidden above and below),
and Esc aborts a running side prompt (including its queue); another Esc closes the overlay.

The overlay shows only the latest answer. Completed exchanges are saved as hidden
session entries and restored on session/branch changes. In non-TUI hosts replies
appear as visible notes. Side content never reaches the main agent's context,
compaction or branch summaries.

---
status: accepted
---

# Dual-sheet task inspector geometry, breakpoint, and focus model

On desktop List view, Kagelin previously mounted a permanent 40% side pane that rendered an empty placeholder when no task was selected, while stealing DOM focus into the title field on selection. On viewports below 1280px, the 40% pane became too narrow (253px usable width after cushion), clipping footer actions and project pickers.

## Decisions

- **Docked Context Rail / Task Inspector slot at ≥1280px.** When `quietChrome` is off, desktop List view (and ungrouped Board view) reserves a fixed right-hand column (`w-[380px] 2xl:w-[440px]`) that hosts `TasksDayContextRail` when idle and swaps in-place to the Task Inspector on selection with zero layout shift (`duration-150`, `var(--ease-fast)`). In `quietChrome` mode, the rail is hidden and the list expands to full width (`xl:max-w-none`), animating the inspector in on demand. Clicking empty canvas or pressing `Escape` dismisses the inspector back to the rail (or full width in `quietChrome`).
- **Top edge aligned with task card baseline (`pt-2`).** The inspector container top padding is standardized to `pt-2` (8px), aligning pixel-perfect with the `first:mt-2` baseline of the task card stack and Kanban columns.
- **Board View uses an unblurred Overlay Drawer only.** To preserve the horizontal integrity of multi-column Kanban boards without squeezing columns into a narrow horizontal scroll, the inspector in Board view mounts exclusively as a floating 440px overlay drawer with zero background blur (no split-mode toggle). Background columns remain 100% sharp and readable and can scroll past the overlay.
- **Vim list navigation focus retention.** Docked inspection sets `autoFocusTitle: false` so that DOM focus remains on the list scroll container. Users can continuously navigate and toggle tasks (`j`, `k`, `x`, `d`) while inspecting details. Pressing `Enter` or `o` enters the editor; `Escape` exits.
- **Breakpoint threshold raised to ≥1280px.** Below 1280px, all viewports (mobile and tablet) route through the unified modal sheet (`TaskSheet`), eliminating redundant intermediate dialog implementations and button clipping.
- **URL reflection via `replaceState`.** Desktop docked inspection updates `?task=<id>` via `window.history.replaceState` without pushing browser history entries, surviving reload while keeping the browser back stack clean. Mobile modal inspection preserves ADR 0011 synthetic back anchors.

## Considered Options

- **Permanent 40% empty pane on desktop.** Rejected: personal daily task management is an execution flow, not a 500-ticket backlog. An empty box wastes 40% of screen real estate.
- **Squishing Kanban boards to 60% in Board View.** Rejected: Kanban boards are intrinsically horizontal. Compressing width to 60% cuts visible columns from 4+ to ~2, forcing awkward horizontal scrolling.
- **Auto-focusing title in docked side pane.** Rejected: steals DOM focus immediately upon selection, breaking `j`/`k`/`x`/`d` keyboard traversal and typing navigation keys into the task title.
- **Bento / Masonry Grid View.** Permanently rejected: tasks are homogeneous text records without variable aspect-ratio media; masonry breaks baseline scannability.

## Consequences

- `SplitViewLayout` as an outer wrapper in `HomeClient` is eliminated; a single task container manages layout switches internally without remounting the task tree.
- Desktop users get useful day context (overdue/today/done summary, upcoming schedule, today's focus total) in the idle right-hand column with zero layout shift when inspecting a task; `quietChrome` still provides a distraction-free full-width list.
- Board view retains full visibility of all columns during card inspection.
- Vim keyboard traversal remains unbroken when inspecting tasks.

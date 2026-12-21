# DESIGN.md

UI taste for Conduit, written from corrections the owner made. Every rule here is a rule, not a suggestion. When you build or change UI in `apps/client` or `packages/ui`, follow all of them.

## Workflow

**Start with the running app.** Design new pages, page sections, and large components in Doop before you write code. Large components include composers, side panels, and settings forms. Skip Doop for small changes such as a spacing fix, a single toolbar button, or a copy edit.

1. **Capture the closest existing screen.** Reuse a running preview or run `pnpm start` from the repository root if the build is current. For a development build or a signed-in test account, follow [verify-conduit](../.agents/skills/verify-conduit/SKILL.md). Open the screen at the target viewport and theme. Use the [ui-sdk agent bridge](../apps/client/src/components/agent-bridge.tsx) to open the relevant menus and dialogs. If the browser lacks WebMCP, use Playwright. Take a screenshot of each state you need.
2. **Match the existing layout.** Check the [app shell](../apps/client/src/components/app-shell.tsx) and the rendered screen before you draw the first frame. On desktop, the navigation rail sits outside the rounded workspace inset. The workspace sidebar and channel content share that inset. Preserve the search bar, active channel, header, and tabs when you add a feature.
3. **Match the controls.** Check the component's `variant` and `size` where the app uses it. Read the matching [shadcn component](../packages/ui/src/components/) and [theme tokens](../packages/ui/src/styles/globals.css). For example, match the [button](../packages/ui/src/components/button.tsx) height, padding, icon gap, radius, and inset shadows. Conduit uses the [`ui-sdk-nova` style](../packages/ui/components.json).
4. **Design in Doop.** If the PRD links to a canvas, use that canvas. Inspect its tokens and components through the Doop MCP. If they differ from the running app, correct the shared styles before you reuse them across frames.
5. **Compare before requesting approval.** Use `get_frame_screenshot` to compare the frame with the app at the same viewport and theme. Fix unintended differences in the layout and controls. Show the owner the revised screenshot. Wait for the owner to approve the frame in Doop. Never set the approval status yourself.
6. **Build the approved layout** with `@conduit/ui/components/*`. The frame defines the layout and hierarchy. The components provide the theme, keyboard behavior, and focus handling. Never paste the frame's HTML into `apps/client`.

<!-- 2026-12-19: "use doop mcp to design new UI first (only large UI like new pages, large components, UI sections,...), then use shadcn/ui + ui-sdk to build the components." -->

## Components

- **Just use shadcn. Every control, form, table, menu, dialog, empty state and loading state is built from `@conduit/ui/components/*`.** Never hand-roll one with raw HTML elements and Tailwind. Before writing markup, open `packages/ui/src/components/` and find the part. When it is missing, add the shadcn component to `packages/ui` first, then use it. This includes `Field` for forms, `Empty` for empty states, and `Skeleton` for loading states. When shadcn has no such component, build it in `packages/ui` from `@ui-sdk/react` primitives, following the `ui-sdk` skill.
  Why: hand-built controls drift from the kit's spacing, focus and theme, and the owner had to point out `field.tsx`, `empty.tsx` and `skeleton.tsx` one by one. `apps/client/eslint.config.mjs` blocks the raw elements in feature code.
  <!-- 2026-11-13: "Why not use field.tsx components"; "just fucking use shadcn" -->

## Surfaces

- **Tabs directly under a page header have no top border.** The header and its tabs read as one block. Only the line under the tabs stays.
  Why: a line between them cuts the header off from its own tabs.
  <!-- 2026-11-13: "I don't like the top border of the view tabs, remove it" -->
- **Overflowing horizontal `TabsList` (`variant="line"`) strips wrap in a `min-w-0 scroll-px-8 overflow-x-auto overflow-y-hidden no-scrollbar` container with no fixed height (`h-*`), edge-fade `mask-image` driven by `data-overflow-start`/`data-overflow-end`, and overlaid `Button` chevrons (`variant="ghost"`, `size="icon-xs"`) that transition `opacity`, `transform`, and `visibility` in 150ms `ease-out`, never a visible `ScrollBar` or inline-mounted chevrons.**
  Why: a fixed height offsets the active underline from `border-b`; a visible scrollbar looks like the active-tab underline; inline mounting shifts the strip mid-scroll; omitting `min-w-0` stretches the page column.
  <!-- 2026-11-30: "I want to use chevrons for room-tabs.tsx instead of scrollbar"; "there's a weird gap from the tab triggers to the bottom border. I removed the gap by removing h-10 from the div." -->
- **Every empty, no-results and error state uses the `Empty` parts from `@conduit/ui/components/empty`, centred in the area the content would fill.** Give it an icon, a title, one sentence and at most one action. Let the scroll area stretch so it centres vertically.
  Why: a centred empty state reads as deliberate, not as a broken list.
  In a chat, a turn the AI couldn't answer, or one that failed, shows inside the transcript under its question, so the earlier turns stay in view. A chat with no turns is still a centred `Empty`.
  <!-- 2026-11-13: "render the empty states at the center of the page using empty.tsx" -->
- **Modals and popovers (`Dialog`, `Popover`) use `rounded-lg`, never `rounded-xl`. Form fields (`Input`, `Textarea`), grouped controls (button groups, toggle groups), and menus (`Select`, `DropdownMenu`, `Combobox`) use `rounded-md`, never `rounded-lg`. Items inside a menu use `rounded-sm`.**
  Why: a radius nested inside another must be smaller than its container, keeping one consistent three-tier radius hierarchy.
  <!-- 2026-11-13: owner changed rounded-lg → rounded-md in button-group, toggle-group, select; rounded-md → rounded-sm on menu items -->
  <!-- 2026-11-30: commit 5b8ecfe changed dialog rounded-xl → rounded-lg, textarea rounded-lg → rounded-md -->
- **Popover forms with action buttons place those buttons in a full-bleed tinted footer (`bg-muted/50 -mx-2 -mb-2 border-t p-2 rounded-b-lg`), matching `DialogFooter`.**
  Why: gives popover forms the same visual separation between body and actions as dialogs instead of floating buttons inside the form padding.
  <!-- 2026-11-30: commit 5b8ecfe updated popover.tsx p-2.5 → p-2 and canvas-comment-popover.tsx footer to bg-muted/50 -mx-2 -mb-2 border-t p-2 rounded-b-lg -->

- **Every AI feature a person starts (thread, channel and DM summaries, Catch me up, and any new one) opens in a `Dialog`. Never render its output inline in the page.** Passive AI labels, such as the urgency note on an Activity row, stay inline. Ask Conduit is the one exception: it is a chat, so it opens in the side card from xl and in a right `Sheet` below it, where it stays open beside the message it cites.
  Why: the output is temporary and must not push the conversation or the feed around.
  <!-- 2026-11-14: "I prefer a dialog for each AI feature, instead of rendering them inline." -->
  <!-- 2026-11-22: "implement Ask Conduit as a chatbot and use it via the side-panel.tsx" -->

## Color

- **Link-style text and mention pills use `text-link` (the `--color-link` token), never `text-primary`.**
  Why: the primary color is for actions, so links get their own color.
  <!-- 2026-11-09: owner replaced text-primary / --color-primary with text-link / --color-link in message-row and typeset.css -->
- **Inline text highlights (`<mark>` and editor comment marks) always set `text-inherit` or `text-foreground` and maintain readable contrast in both light and dark themes.** Never rely on the browser's default `<mark>` text color.
  Why: the browser default `<mark>` uses black text, which becomes unreadable on dark-theme translucent highlights.
  <!-- 2026-11-30: "the texts that got commented are really hard to read"; "None focused comments are still very hard to read" -->

## Typography

- **Every emoji the UI shows renders through the Twemoji component, never the system font.** That covers message text, reaction pills, pickers, suggestion menus and the composer. Emoji inside code stay as typed.
  Why: emoji must look the same on every platform.
  <!-- 2026-11-10: "render the emojis with Twemoji so that they look the same across all platforms" -->
- **An icon inside a `Button` gets `data-icon="inline-start"` or `data-icon="inline-end"` and no size class.**
  Why: the button variant then sizes and spaces the icon.
  <!-- 2026-11-07, 2026-11-09: owner replaced size-3.5 classes with data-icon="inline-start" in settings-nav and message-row -->

- **Text an AI model writes renders through `Markdown` from `@/components/markdown`, never as plain text.**
  Why: the same text, once shared to a channel, renders as Markdown, so the dialog must show it the same way.
  <!-- 2026-11-14: "Why not use the markdown rendering? Our own markdown renderer?" -->

## Spacing & layout

- **List pages (feeds, tables, Activity) span the full content width with equal side padding. Never cap the whole column with `max-w-*`.** Form pages such as settings may cap at a reading width.
  Why: a capped list column leaves an enormous empty gap on wide screens.
  <!-- 2026-11-13: "There's an enormous gap on the right side" -->
- **Form layouts use the `Field` parts (`FieldSet`, `FieldLegend`, `FieldGroup`, `Field`, `FieldLabel`, `FieldDescription`). Never a raw `<fieldset>`, `<legend>` or `<label>`.**
  Why: form spacing and the label-to-input link stay the same everywhere. Lint enforces it.
  <!-- 2026-11-13: "Why not use field.tsx components for feed-filter-popover.tsx?" -->
- **Panel headers (`h-12` / `min-h-12`) with a `size="icon-sm"` (32px) button on the right use `pl-4 pr-2`, never symmetric `px-4`.**
  Why: top and bottom inset around a 32px button in a 48px header is 8px (`2`), so `pr-2` keeps the right inset equal to the top and bottom insets instead of leaving 16px on the right.
  <!-- 2026-11-30: "the canvas-history-panel.tsx header so that the top and left padding to the close button are the same"; commit 5b8ecfe in canvas-comments-panel.tsx -->
- **Corner-anchored overlay buttons inside a media or banner container use equal inset on both edges (`right-2 bottom-2`), never asymmetric offsets.**
  Why: asymmetric corner offsets (such as `right-4 bottom-3`) make the button look misaligned against the container's corner.
  <!-- 2026-11-30: owner changed Change cover button in canvas-heading.tsx from right-4 bottom-3 to right-2 bottom-2 -->
- **Compact count `Badge`s inside menu items sit next to the label (`ml-1 px-1 py-0`), never pushed to the far edge with `ml-auto`.**
  Why: keeps the count visually attached to its label and reserves the far-right column of a menu row for shortcuts or submenu chevrons.
  <!-- 2026-11-30: owner changed Badge in canvas-action-menu.tsx from ml-auto to ml-1 px-1 py-0 -->
- **A `Button` holding truncating text (`<span className="truncate">`) inside a flex row always sets `min-w-0 shrink` (overriding `buttonVariants`'s default `shrink-0`), and every flex ancestor between it and the bounded container sets `min-w-0`.**
  Why: `Button` ships with `shrink-0`, so a long name refuses to shrink and pushes sibling action buttons out of the header.
  <!-- 2026-11-30: "the workspace name is too long that makes the settings and new message buttons overflown. Fix that using truncate an add a rule too." -->

## Motion

- **Suspense fallbacks are `Skeleton` blocks with fixed widths, sized to the loaded layout.** Measure the loaded page (Playwright) rather than guessing. Static UI (headers, labels, nav) renders outside the `<Suspense>` boundary; only data-driven parts wait behind it.
  Why: nothing shifts when the data arrives, and static parts show instantly.
  <!-- 2026-11-07: "Use skeleton.tsx … calculate the exact pixel … static UIs don't need to be in <Suspense />" -->
- **A conversation log (channel, DM, thread) loads behind `ConversationLoading`: one `Spinner` that fades in after 300 ms. Never message-row skeletons.**
  Why: fake message rows read as real messages, and the delay keeps a cached log from flashing a loader.
  <!-- 2026-11-15: "Don't render skeletons for conversation messages. Render a spinner.tsx" -->
- **Popups keep their open and close animation. Never add `animate-none!` to them.**
  Why: a popup that just appears feels abrupt.
  <!-- 2026-11-07: owner removed animate-none! from combobox, context-menu, dropdown-menu, select -->

- **An AI loading state shows `AILoader` (`@conduit/ui/components/ai-loader`) in the leading slot (the bullet gutter or icon spot), and its status text uses the `shimmer` class from `shadcn/tailwind.css`.** Never a spinner, a `Skeleton` or an empty indent. Each caller picks a `dotSize` that fits its slot.
  Why: every AI wait looks the same and leaves no blank gap.
  <!-- 2026-11-14: "Use shadcn text-shimmer css for the AI loading"; "render the ai-loader.tsx to replace that gap"; owner set dotSize={2} in the summary dialog -->

## Interaction

- **Typeahead and picker menus (mentions, emoji, commands) keep every row one fixed height: icon or avatar, the name, and at most a short tag such as "You". The highlighted row's full detail (email, description) shows in a fixed-height footer strip, never inside the row.**
  Why: people with the same name or avatar must be told apart, and detail swapped into a row cuts off the name and makes it jump as the highlight moves.
  <!-- 2026-11-10: "how about always show the mail but only on hover/highlight?", then picked the footer strip -->
- **A search that filters a list sits in that list's toolbar, next to its Filter control, as an icon that opens a field.** Never put it in the page header.
  Why: the "what am I looking at" controls belong together.
  <!-- 2026-11-13: "I don't think placing the filter search input at that position would bring a good UX" -->
- **A control whose menu sets a state always shows the current value in its trigger, with a default label ("None") when nothing is set.**
  Why: the person can see the current state without opening the menu.
  <!-- 2026-11-13: "Don't just render the checkbox, render the select content label too (render the default one if none selected)" -->

- **AI responses stream into view as the model writes them. The reasoning trace is never sent to the client or shown.**
  Why: people watch the answer form instead of waiting on a loader, and reasoning is noise to them.
  <!-- 2026-11-14: "stream AI response (response only, do not render reasoning trace)" -->

## Code style

- **JSX conditionals use `cond && (…)`, never `cond ? (…) : null`. When the condition is a number, use the ternary**, so a `0` never renders.
  Why: `&&` is shorter to read; the number case is the one place it leaks. Lint flags the ternary; disable it on the line for a number condition.
  <!-- 2026-11-07: owner rewrote `? … : null` to `&&` in member-actions, workspace-header; 2026-11-14: "When a condition is a number, use ternary." -->
- **Changing the search params of the page on screen (`thread`, `message`, filters) goes through nuqs (`useQueryState` / `useQueryStates`).** Never a `<Link>`, `router.push` or `useSearchParams` to the same page. Lint bans `useSearchParams`.
  Why: a Next navigation updates the URL, but nuqs state never sees the change, so nothing reacts.
  <!-- 2026-11-14: "It only append the query param to the url, but not changing the state. Use nuqs for that." -->

# Agent Note: Desktop surface Phase 2, slice E — subagent parallel view (ui-subagent tree tab)

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-e-subagent-tree-view.zh.md)

## Problem

The session-header subagent catalog action already offered a popup tree, but there was no persistent in-conversation view of the session's parallel subagent work: no conversation tab showing the forest with per-node status, no expandable branches, and no one-click jump from a finished child to its transcript. The M2 breakdown scoped P2-E to a conversation-layout panel reusing the trajectory/subagent event data with result navigation.

## Decision

### A conversation view tab fed entirely by the session store

No new RPCs and no host changes: the per-parent subagent catalogs already ride the session store (`sessions.list` snapshot's `subagentsByParent`, refreshed by `sessions.refreshSubagents`), and the running-descendant totals come from the existing lineage index (`indexSubagentDescendants` over the session summaries). The new `subagent-tree` view tab (a `conversation.view` entry, order 15, in `ui-subagent`) is therefore a pure reader like ui-trajectory's tab.

### The tree derivation and the panel

- `deriveSubagentForest(root, catalogs, expanded, summaries)` (pure, `subagent-tree.ts`) projects the forest as a pre-order row list: every row carries the child's label, mode, activity, branch flag, depth, and the lineage descendant/running counts; diagnostics render as their own row; a branch whose catalog has not been fetched contributes no rows yet.
- `SubagentTree` renders the rows with a running/quiet status dot, mode tag, expandable branch chevron, and the running-descendant badge; it fetches the root catalog on mount/session change and each expanded branch's catalog on demand, and clicking a child opens its transcript through the standard subagent navigation (`sessions.openSubagent`) — the same result-jump path the catalog action uses.

### Fixture and E2E

The connection fixture's `subagents.list` now serves a canned parallel-work catalog for the resident session (a running continuable branch with children, plus a finished one-shot task). The desktop E2E opens the session, switches to the 子代理 tab, asserts both rows render with status dots, and jumps to the one-shot child — the read-only composer takeover (`一次性子代理记录`) proves the transcript navigation landed.

## Alternatives considered

- **New host event stream for subagent progress**: rejected — the per-parent catalog snapshots already carry activity and lineage; adding a push stream would duplicate state the session store owns.
- **Reusing the header popup**: rejected — P2-E wants a persistent, tab-addressable surface parallel to trajectory/terminal, not another popup; the popup stays as the compact entry point.
- **Rendering a full recursive fetch on mount**: rejected — the panel fetches root + expanded branches only (lazy, per the store's per-parent catalog lifecycle).

## Consequences

- Sessions get a persistent subagent forest tab with status and running counts, plus one-click transcript jumps; the header catalog action is untouched (zero regression).
- The view is a pure reader over the session store — no new protocol, no host changes, browser-safe; the `slash.menu`-style locale additions are confined to the `subagent` namespace.
- Fixture + E2E coverage: tree render (labels/status), branch expansion fetch, and the result-jump navigation.
- Deferred: live per-child progress deltas (a push stream), per-node duration, and cross-session aggregation (all P2-D2-style follow-ups).

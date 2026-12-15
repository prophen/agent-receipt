# Build log

- **Project:** Agent Receipt
- **Event:** Build Break
- **What it does:** An approval inbox and plain-English receipt for AI agents: reads go through, anything that posts or sends pauses until a human approves or denies it, with a live feed in Convex.
- **Live app:** not deployed yet
- **Repo:** https://github.com/prophen/agent-receipt
- **Frontend:** React, TypeScript, Vite and Convex React hooks (local only)
- **Convex deployment:** local anonymous deployment for development; no cloud deployment yet
- **Components:** none
- **Partner stack:** convex, composio, mastra
- **Convex features:** schema, indexes, queries, mutations, internal mutations, actions ("use node"), realtime queries
- **Auth:** none yet
- **AI models:** openai/gpt-4.1-mini
- **Started:** 2026-12-15T06:55:00Z
- **Last updated:** 2026-12-15T08:41:35Z

## Partner evidence

- **Convex:** schema, queries, mutations and "use node" actions drive the run, the event feed and approvals: `convex/schema.ts`, `convex/runs.ts`, `convex/agent.ts`
- **Composio:** a Composio session with Slack tools and Approvals gating the send tool, driven through `session.execute`: `convex/agent.ts`, `lib/agentLib.ts`
- **Mastra:** a Mastra Agent with tool suspend and resume, run snapshots stored in Convex: `lib/agentLib.ts`, `convex/agent.ts`, `convex/mastra/storage.ts`

## Log

### 2026-12-14 (night): feasibility spike
- Proved the core loop locally: a Mastra agent calls Composio tools, a risky call pauses the run, and an approval stored in Convex resumes it from a separate action call.
- Composio raises `ComposioToolInputRequiredError` for a gated tool and the Mastra provider's wrapped tool does not catch it, so our wrapper catches it, records an approval row and suspends.
- Found that a suspended run snapshots about 5.8x the tool output and that Convex rejects records over 1 MiB (a 1.2 MB tool result failed). Fix: trim tool output (strings 1,500 chars, arrays 25 items) before it returns to the model.
- Found that Convex reorders object keys, which broke the mock's request-state hash on resume. Fix: canonicalize keys before hashing.
- Kept approval secrets in a server-only table that no public query can read.

### 2026-12-15 (early): real Slack, live check
- Switched the test surface to a throwaway Slack workspace and connected it with a Composio connect link.
- Verified the real tools: find channels, read history (10 messages, about 2.4 KB), send message. The send is gated: it throws the approval error with a form asking approve, always approve or deny. For Slack the error carries no `requestState`, so the wrapper treats it as optional.
- Deny returns a failed result and posts nothing; checked against channel history before and after.
- Ran the loop in local Convex with the real Slack session and real model: the agent read the channel, drafted a reply to an open question, paused for approval, and a deny resumed it cleanly.
- Ran the approve path once: exactly one labelled test message posted after approval; events were tool_call, approval_requested, approval_decided, tool_result.
- Fixed deny wording: on a user deny the agent is now told explicitly that the user denied the action, so it no longer blames permissions.

### 2026-12-15 — M1 live feed
- Built a mobile-first activity feed for the newest run. Each event expands to show its tool, status and available preview.
- Added an internal demo that streams six synthetic events and pauses at a simulated Slack approval. No model or Slack calls are involved.
- Verified the production build and watched the feed update without refreshing in Chrome. Checked the expanded draft at widths of 320, 390 and 1280 pixels.

### 2026-12-15 — Local connection recovery
- Routed local Convex subscriptions through Vite so the browser only needs the page’s port. Added a retry notice and reload button after six seconds offline.
- Checked the production build and verified live demo updates in the local preview.

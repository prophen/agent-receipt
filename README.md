# Agent Receipt

A live approval inbox and a plain-English receipt for AI agents. Reads and drafts go through; anything that posts, sends or deletes pauses until you tap Approve or Deny, and Convex streams every step live.

Built for Build Break (Dec 14-20, 2026).

## Stack
- **Convex**: tables, mutations, queries, "use node" actions, realtime feed (local anonymous deployment for development)
- **Mastra**: the agent, tool suspend/resume, run snapshots stored in Convex with `@mastra/convex`
- **Composio**: Slack tools through a Composio session, with Composio Approvals gating `SLACK_SEND_MESSAGE` (`@composio/core`, `@composio/mastra`)
- **OpenAI**: `gpt-4.1-mini` is the model the agent runs on

## How it works
1. A Composio session exposes three Slack tools (find channels, read history, send message). Sending is marked `requireApproval`.
2. When the agent tries to send, Composio throws `ComposioToolInputRequiredError`. Our wrapper catches it, writes an `approvals` row, and suspends the Mastra run.
3. You tap Approve or Deny (a Convex mutation). A resume action reattaches the Composio session and calls `session.execute` with your decision. A denied call never runs, and the agent is told plainly that you denied it.
4. Every step is an `events` row, so the feed and the receipt are built from what actually happened.

Status: the pause/approve/deny loop works end to end from scripts. The local UI streams the latest run. Starting runs and deciding approvals from the UI, receipts and public hosting are still planned.

## Local live feed

Use Node 22.12+ and npm. The demo uses synthetic events and needs no API keys or Slack account.

```bash
npm install
npm run backend
```

Wait for anonymous Convex to generate the local client URL and types. Leave it running. In a second terminal, run `npm run dev` and open the URL Vite prints. In a third terminal, run `npm run seed`. Each invocation creates a new demo run and streams six events over seven seconds. Expand an event to inspect the details. The demo ends at a simulated approval request and cannot send a message.

Run `npm run build` after Convex generates its types to type-check the frontend and build it into `dist/`.

## Optional Slack scripts

Use a throwaway Slack workspace only. The Slack toolkit acts as the connected user. If you already have a connection, reuse its identifiers and skip the connection step. You can keep the two identifier exports in a private, ignored `.env.slack.local` and run `source .env.slack.local` in each new script shell. Keep API keys out of the frontend.

```bash
# 1. Keys and ids, from .env.example, exported in your shell
export COMPOSIO_API_KEY=...   OPENAI_API_KEY=...   COMPOSIO_USER_ID=my-test-user

# 2. Connect Slack: this prints a Composio connect link. Open it, approve the app in your
#    throwaway workspace, then re-run the script to confirm the connection is ACTIVE.
npx tsx scripts/04-live.ts

# 3. Find your test channel id, set TEST_CHANNEL_ID, and run read-only checks (never posts)
npx tsx scripts/05-live-check.ts
export TEST_CHANNEL_ID=C...
```

## Try the loop
- Mock tools, no accounts needed: `npx tsx scripts/02-run.ts "Read the channel then post one reply" approved,denied`
- Real Slack, deny path (posts nothing): `npx tsx scripts/06-live-run.ts "Read the channel history and reply to the open question" denied`
- Real Slack, approve path (REALLY posts one labelled test message): `npx tsx scripts/07-approve-test.ts`

## Layout
- `src/`: React live feed and responsive styles
- `convex/demo.ts`: internal demo seed and scheduled events
- `convex/schema.ts`: Mastra tables plus `runs`, `events`, `approvals`, `approvalSecrets`
- `convex/runs.ts`: mutations and queries (approval secrets are only reachable from internal functions)
- `convex/agent.ts`: "use node" actions `start`/`resume` (mock tools) and `liveStart`/`liveResume` (real Slack session)
- `lib/agentLib.ts`: agent, approval wrapper, mock Composio session, output trimming
- `scripts/`: the runnable checks above
- `docs/plan.md`, `hackathon.md`, `AGENTS.md`

## Notes
- Tool output is trimmed before it is stored: a suspended run snapshots about 5.8x the tool output, and Convex records are capped at 1 MiB.
- Keys are passed to actions as arguments only for local development. Move them to Convex env vars before any deploy.

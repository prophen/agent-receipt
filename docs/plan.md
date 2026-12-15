# Agent Receipt: plan

**One-liner:** a live approval inbox plus a plain-English receipt for AI agents. A Mastra agent uses Composio tools. Risky calls pause, you approve or deny from your phone, and Convex streams everything live.

Labels: VERIFIED = run against the real services. ASSUMED = reasonable guess. SPIKE = tested early.

## 1. Build Break requirements
- Use Convex and at least one partner. Public GitHub repo, live URL, and a `hackathon.md` build log at the repo root.
- A partner counts only with an import or SDK call in source, a registered component, or a checked-in config. A dependency alone is not proof, and README text does not count. We use `@composio/core` (session, tools, approvals) and `@mastra/core` (Agent, suspend/resume) in app code.
- `hackathon.md` header labels, in order: Project, Event, What it does, Live app, Repo, Frontend, Convex deployment, Components, Partner stack, Convex features, Auth, AI models, Started, Last updated. Then "## Partner evidence" and "## Log".
- Window: Week 1 closes Sunday Dec 20 at 11:59 PM PT.

## 2. What it is
For anyone who runs an agent with real access to their accounts and does not want to babysit it. Reads and drafts go through. Anything that sends, posts or deletes waits for you. When the run ends you get a receipt: what it did, what you blocked, what failed.

## 3. Core flow
1. Open the app on a laptop and a phone.
2. Type a task: "Follow up on every question in the test channel that is still waiting on a reply."
3. A live feed shows each tool call as it happens.
4. The agent tries to post. The run pauses. A card shows the channel and the exact message. Buttons: Approve, Deny, Always allow this tool (this run).
5. Deny one, approve another. The agent continues. If denied, the model is told so plainly and moves on.
6. The receipt: **Did**, **Blocked**, **Failed**, plus a short summary.

## 4. Stack
- **Frontend:** React + TypeScript + Vite with Convex React hooks. Mobile-first approvals screen. Convex static hosting for the live URL (a *.convex.site address).
- **Backend:** Convex, with "use node" actions for the agent.
- **Agent:** Mastra Agent with Composio tools via `@composio/mastra`; state in Convex via `@mastra/convex`.
- **Model:** OpenAI gpt-4.1-mini.
- **Optional:** WorkOS AuthKit, Sentry.

## 5. How approvals work (VERIFIED in the spike)
1. Create the Composio session with `requireApproval` on `SLACK_SEND_MESSAGE`. Expose only three tools: find channels, read history, send message.
2. Get tools from `session.tools()`. Wrap each tool's execute. The wrapper logs a tool_call event, runs the tool, and on `ComposioToolInputRequiredError` writes an approvals row, stores the server-only state, and calls `ctx.agent.suspend()`.
3. The action sees `finishReason: "suspended"` and marks the run waiting_approval.
4. Approve/Deny is a mutation that records the decision. A resume action reattaches the session (`composio.toolRouter.use(sessionId)`) and calls `agent.resumeGenerate`. The wrapper then calls `session.execute(slug, args, { inputResponses })` with the decision.
5. Deny returns `resultType: "failed"`. We turn that into an explicit USER_DENIED message so the agent says the user denied it.

Facts from the live check:
- The Slack approval error carries a form with `decision`: approve, always_approve or deny. There is no `requestState` for Slack, so it is optional.
- A deny or decline never runs the tool; channel history was identical before and after.
- Sessions only accept slugs from the tool-router catalog.
- Convex caps records at 1 MiB and a suspended run snapshots about 5.8x the tool output, so tool output is trimmed.
- The Slack toolkit acts as the connecting user, so test messages post as that user. Use a throwaway workspace.

## 6. Data model (Convex)
- **runs:** prompt, status (queued, running, waiting_approval, completed, failed), mastraRunId, composioSessionId, model, startedAt, finishedAt, lastText.
- **events:** runId, seq, ts, kind (tool_call, tool_result, approval_requested, approval_decided, error, ...), toolSlug, risk, status, summary (plain English, written by our code), argsPreview.
- **approvals:** runId, toolCallId, toolSlug, humanMessage, argsPreview, status (pending, approved, always_approved, denied, expired), decidedAt.
- **approvalSecrets:** server-only, never returned by a public query: approvalId, requestState (optional), questionIds, fullArgs.
- **Still to add:** receipts (runId, headline, did[], blocked[], failed[], summaryText), and optionally policies and demo fixtures.

Receipt rule: counts and the Did/Blocked/Failed lists come from the events table in code. The model only writes a 2-3 sentence summary from those facts, so a receipt cannot claim something that did not happen.

## 7. Live URL safety
The live URL must work for judges but must never let a stranger trigger a post from a real account.
- **Public view:** opens on a read-only replay of a recorded real run (events, an approval, the receipt). No sign-in.
- **Try it:** a "Run on a sandbox channel" button that uses a throwaway workspace with made-up messages, rate-limited per visitor.
- **Owner mode:** real runs and phone approvals only work for the owner (a passphrase stored in a Convex env var is enough for a first pass; WorkOS only if there is slack).

## 8. Milestones
| When (PT) | Milestone | Done when |
|---|---|---|
| Mon Dec 14 night | M0 Spike (done) | Pause, approve, deny and resume work with real Slack, real model, local Convex. |
| Tue Dec 15 | M1 Skeleton UI | React + Vite app on Convex hooks. Live feed from the events table; seeded fake events for development. |
| Wed Dec 16 | M2 Real agent in the UI | Start a run from the UI; the feed streams the real agent reading the test channel. |
| Thu Dec 17 | M3 Approvals in the UI | Approve/deny/always cards on phone and laptop, resume, a denied send never goes out, deny wording shown. |
| Fri Dec 18 | M4 Receipts + deploy | Receipt generated from events. Read-only replay plus rate-limited sandbox. Deploy (needs the owner's OK). README and hackathon.md filled in. |
| Sat Dec 19 | M5 Polish + film | Rehearse, record the demo video, fix what the recording shows. |
| Sun Dec 20 | Buffer + submit | Submit by about 6 PM PT, well before 11:59 PM PT. |

Each evening: commit, update hackathon.md, note what changed.

## 9. Demo video (about 90 seconds)
1. Hook: "AI agents can post as you. What if you got to say yes first?"
2. Laptop shows the feed, phone beside it, a test Slack channel with made-up messages. Type: "Follow up on every question that is waiting on a reply."
3. Feed fills: read the history, found open questions, drafted replies. Reads go through on their own.
4. The agent tries to send. The run pauses. The phone shows the exact message and channel. Approve two. Deny the third.
5. The agent carries on and says plainly that you denied the third.
6. The receipt: Did, Blocked, Failed. Show the channel: only the approved messages are there.
7. Stack in one line: Mastra agent, Composio tools and approvals, Convex live feed.
Film notes: fake contacts only; nothing real is on screen.

## 10. Risks and cuts
| Risk | Mitigation or cut |
|---|---|
| Live URL abused | Read-only replay by default, rate-limited sandbox, owner-only real runs. |
| Phone approval flow is flaky | The laptop card works the same; film with both. |
| Run snapshot too large | Tool output trimming (done). Lower history limits. |
| Time | Cut "always allow", cut WorkOS and Sentry, keep replay + one live approval. |
| Model ignores deny | The explicit USER_DENIED result and instructions are in place; test in the UI. |

## 11. Costs
Convex free plan (assumed enough), Composio free plan (10,000 tool calls a month), a few dollars of OpenAI at most. No domain. Anything that costs money, any sign-up, and any deploy needs the owner's explicit OK.

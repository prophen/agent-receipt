# Build log

- **Project:** Agent Receipt
- **Event:** Build Break
- **What it does:** An approval inbox and plain-English receipt for AI agents: reads go through, anything that posts or sends pauses until a human approves or denies it, with a live feed in Convex.
- **Live app:** https://accurate-boar-505.convex.site/
- **Repo:** https://github.com/prophen/agent-receipt
- **Frontend:** React, TypeScript and Vite, with Convex React hooks in the local owner app
- **Convex deployment:** accurate-boar-505 (public replay and sandbox), anonymous local backend for the full app
- **Components:** none
- **Partner stack:** convex, composio, mastra
- **Convex features:** schema, indexes, queries, mutations, internal mutations, actions ("use node"), scheduled functions, realtime queries, HTTP actions
- **Auth:** owner passphrase in Convex environment, public replay and rate-limited sandbox
- **AI models:** openai/gpt-4.1-mini
- **Started:** 2026-12-15T06:55:00Z
- **Last updated:** 2026-12-20T23:28:34Z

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

### 2026-12-17 — M2 read-only Slack tasks
- Added a task box and agent response to the feed. Convex validates the task, creates a run and schedules a Mastra action in one transaction.
- Restricted the UI session to Slack history in the configured test channel. Local Convex holds the credentials. The feed records the message count without copying message previews.
- Ran one approved gpt-4.1-mini test from the UI. The agent reported ten messages, matching the Slack result. No send tool was available. Checked blank and oversized tasks, the production build and mobile and desktop widths.

### 2026-12-17 — Approvals, receipts and local demo
- Added exact draft review, denial and run-scoped always allow. The owner decision and resume scheduling commit together. Composio only sees a send after the local gate allows it.
- Moved legacy action credentials to server settings and restricted Mastra storage and actions to internal calls. The public replay uses the timing and count from a recorded Slack read with a simulated approval and denial.
- Built event-derived receipts with optional model summaries, a three-reply rehearsal and an opt-in sandbox with browser and global quotas.
- Passed eight offline tests, the backend type check, the production build and a local integration suite. Verified Mastra suspend and resume with a mock model against local Convex storage.
- Recorded an 80-second silent rehearsal across desktop and mobile browser layouts. Two approvals and one denial produced three completed actions including the read, one block and zero failures. No real messages were sent.

### 2026-12-18 — Live denial and replay release
- Ran one authorized gpt-4.1-mini task against the test channel. It read ten messages, paused on the exact draft, and resumed after denial. The receipt showed one completed read, one blocked send and no failures. Nothing was sent.
- Replaced the simulated replay scene with the six recorded events, omitting channel identifiers and private message history. Adjusted playback timing to leave the draft on screen for review.
- Published the isolated replay to a free Convex project. Verified its only route is GET / and no environment variables are configured. Checked playback, skip, restart and receipt counts at mobile and desktop widths. No owner or sandbox functions were deployed.

### 2026-12-18 — GitHub review
- Prepared the source and public replay for owner review before the Build Break submission.

### 2026-12-18 — Till Tape redesign (local only)
- Compared three interactive design directions in `design/agent-receipt-directions/index.html` using the synthetic #launch rehearsal, then revised them against an intentional-design checklist. The owner chose Till Tape.
- Rebuilt the owner app and replay around it. Each run prints as a receipt tape, and Slack posts wait on an approval slip. Posting needs a 0.8-second hold, refusing is one tap, and a checkbox allows later replies for the run. Totals print at the end with a note on how they were counted.
- Passed the eight offline tests, the app type check and the replay bundle safety checks. Checked owner and replay layouts at phone and desktop widths in an offline harness with fixture data. The published replay was not redeployed, and no Slack, model or Convex cloud calls were made.
- Owner approved the release: pushed the branch and redeployed the isolated replay build to accurate-boar-505 with the Till Tape design. Verified that GET / serves the new page with its content security policy, that other paths return 404, and that no environment variables are set.

### 2026-12-20 — Rehearsal against local Convex
- Ran the Till Tape owner app against the local anonymous backend and completed a rehearsal. Reply 1 was posted with the hold button, reply 2 was refused, and reply 3 was posted with later replies allowed. Releasing the hold early sent nothing. The receipt counted 3 done, 1 blocked and 0 failed from 14 logged events. No Slack, model or cloud calls were made.
- Fixed invalid list markup on the tape: drafted replies nested one list item inside another.
- On phones, a finished run now keeps its receipt at the top, with the form for the next run below it. Before the first run the form still comes first. Desktop is unchanged.

### 2026-12-20 — Demo video and README explainer
- Recorded an 80-second 1080p Till Tape walkthrough of a Rehearsal run on the laptop and phone layouts, using the local anonymous backend. It shows reply 1 posted with the hold button, reply 2 refused, and reply 3 posted with later replies allowed. The receipt showed 3 done, 1 blocked and 0 failed. No Slack, model or cloud calls were made.
- Added a voiceover version using the owner's ElevenLabs voice. The owner published it on YouTube (https://youtu.be/PMpgpxuMfrw). The README now links to it, with a thumbnail made from the app's Till Tape styles.
- Added a plain-English "How it works" section to the README covering Mastra, Composio, Convex and OpenAI.

### 2026-12-20 — Interactive sandbox
- Published the replay and a sandbox on the existing free project. Composio reads up to ten messages in the configured test channel. Only the count and status reach the browser.
- Visitors can sign or refuse two fictional replies, see the sample channel and receipt change, and try different choices without another Slack request. The public build has no owner tools or Slack send path.
- Verified the production count, mobile and desktop controls, short-hold cancellation, refusals and run-scoped approval. All eleven tests passed. The local quota check accepted two requests and rejected the third.

### 2026-12-20 — Editable replies
- Added draft editing and original-text review to the public sandbox, local rehearsal and owner approval flow. Refusing discards edits. The recorded replay stays read-only.
- Verified the signed wording and fixed destination with mocked Slack calls and checked duplicate decisions on local Convex. Published the isolated sandbox and tested edits, refusal and reset in Chrome. No messages were posted.

### 2026-12-20 — README walkthrough
- Walked through Sam’s checkout question and Jo’s unconfirmed launch date, including the approval choices, receipt counts and how to try the scenario without posting to Slack.

### 2026-12-20 — Social previews
- Added a 1200 × 630 receipt card using the Dec 18 replay counts, Open Graph and X metadata. Built all three targets and checked that both public image handlers return the original PNG locally.

### 2026-12-20 — Public preview release
- Deployed the isolated sandbox with the social card. Verified the live Open Graph and X image links and matched the downloaded PNG byte for byte against the local file.

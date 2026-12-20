# Agent Receipt

Review the exact message an AI agent wants to post to Slack. Edit and approve it from your phone or laptop, refuse it, or allow the remaining sends in that run. The activity feed updates on both screens. The receipt separates completed actions, blocked messages and failures.

Built for Build Break, December 14–20, 2026. [Watch the replay or run the sandbox](https://accurate-boar-505.convex.site/). The full owner app runs on anonymous local Convex.

[![Watch the Agent Receipt demo video on YouTube](docs/media/demo-video-thumbnail.png)](https://youtu.be/PMpgpxuMfrw)

[Watch the 80-second demo on YouTube](https://youtu.be/PMpgpxuMfrw). It walks through a sample Rehearsal run on a laptop and a phone. No Slack messages are posted.

## How it works

### A launch update before your next meeting

You’re leading a product launch. Sam needs to test checkout on mobile, and Jo wants to announce the launch date. You have five minutes before a meeting. You want the agent to catch up on Slack, but Friday is still tentative.

**Give the agent a task.** In the local owner app, choose **Draft replies** and enter a request like this one.

> Check the recent questions in #launch and draft replies. Keep the launch date private until we confirm it.

**Watch the feed.** The agent reads the configured test channel and drafts a reply. The run pauses before posting. You can start on your laptop and review the exact wording and destination on your phone.

**Edit Sam’s reply.** In this example, the agent drafts the following message.

> Sam, the checkout build is on staging. Try the guest checkout flow on your phone.

You need to know whether the confirmation screen appears, so you add a question.

> Sam, try guest checkout on staging from your phone. Can you confirm you see the order confirmation screen after payment?

Hold **Post reply** to send your version. Leave automatic approval unchecked so you can review Jo’s reply too. If you enable it, later replies in this run can go out without another pause.

**Refuse Jo’s draft.** The agent has treated a tentative date as final.

> Jo, we’re launching on Friday. You can announce it today.

Tap **Don’t post**. The agent learns that you refused the message and resumes without sending it.

**Check the receipt.** If the read and Sam’s send both succeeded, the receipt shows **2 completed, 1 blocked, 0 failed**. The activity feed lets you compare Sam’s original draft with the version you signed. A refused message counts as blocked. A send that Slack couldn’t complete counts as failed.

[Try these two decisions in the public sandbox](https://accurate-boar-505.convex.site/). Choose **Run on a sandbox channel**, edit Sam’s reply, hold **Sign reply**, then refuse Jo’s draft. The sample channel shows only your version of Sam’s reply. Both drafts are fictional and nothing is posted to Slack.

### How the services fit together

**Mastra (`@mastra/core`) runs the agent.** The agent uses gpt-4.1-mini to decide its next step, such as reading the channel or drafting a reply. When it reaches a Slack send, it pauses mid-task and saves its place. After you decide, it resumes from that point.

**Composio (`@composio/core`, `@composio/mastra`) connects to Slack.** It gives the agent real Slack tools, such as reading channel history and sending a message, so the app never handles Slack logins directly. Reads go straight through. A send is held until you approve it. If you refuse, the agent is told that you said no, so it reports your decision instead of a permissions error.

**Convex keeps the live record.** Every run, event, approval and receipt is stored in Convex. Your laptop and phone both subscribe to that record, so a decision on one screen appears on the other immediately. Convex also:
- stores the paused agent’s saved state (`@mastra/convex`)
- schedules the next step after you decide
- runs the background jobs
- serves the public replay and sandbox from a separate deployment

**OpenAI is the model, plus an optional summary.** The receipt’s counts come from the event log, not from the model, so the receipt can’t claim a post that didn’t happen. On live runs, a short model-written summary may be added on top of those counts.

**Rehearsal mode** runs the same approval and receipt flow with made-up messages. It makes no Slack or model calls, so it’s free and safe to demo.

## Run the app locally

Use Node 22.12+ and npm. In the first terminal run

```sh
npm install
npm run backend
```

Once Convex has generated the client types and local settings, use a second terminal.

```sh
npm run configure
npm run dev
```

Open the address Vite prints. **Replay** shows a recorded test-channel run with a real approval pause and denial. It includes the test draft and event summaries, with adjusted playback timing. It omits channel IDs, message history and credentials. Playback never queries a private run.

## Public release

Choose **Run on a sandbox channel** to try two decisions. The sandbox counts up to ten recent messages from a throwaway Slack channel. The browser receives only the count and a status. The sample questions and proposed replies are fictional and stay in the browser.

Choose **Restore original** before signing to undo an edit, or **Edited · view original** afterward to compare versions. Refusing discards unsaved edits. The receipt shows two completed actions (the read and a simulated send), one block and no failures. **Try different decisions** reuses the same count.

The free Convex deployment has three public routes. `GET /` serves the replay and interactive page. `GET /agent-receipt.png` serves the social preview image. `POST /sandbox` accepts a visitor ID and can only request a count from the server-configured channel. There is no owner login, Slack send capability, model or private run database in that build.

`npm run build:sandbox` creates an isolated temporary project and prints its path. `npm run build:replay` creates the playback-only alternative. Never deploy the root owner app to the public project.

## Owner access

To try decisions without a model or Slack account, select **Owner**. On macOS, run `npm run owner` to copy the generated passphrase to the clipboard. Paste it into the password field and select **Unlock**. The passphrase lives in the ignored file `.convex/owner` with owner-only permissions. The browser stores it in session storage until you lock or close that tab.

Choose **Start rehearsal**. Approve Sam’s and Jo’s replies and deny Lee’s. The receipt should show three completed actions (one simulated read and two simulated sends), one blocked action and zero failures. Open a second local browser window and unlock it to follow the same task. Rehearsal uses the real decision mutation and receipt builder with fictional data.

## Connect a test workspace

Use only a throwaway Slack workspace. The toolkit posts as the connected user. Live runs incur model charges. Keep the development server and anonymous backend private.

1. Export the four values named in `.env.example` in a private shell. If you already have the local test identifiers, `source .env.slack.local` loads those two exports. Keep API keys out of Vite.
2. For a new test connection only, run `npx tsx scripts/04-live.ts` and authorize the test workspace. Use `scripts/05-live-check.ts` to identify the channel.
3. Run `npm run configure` again. It copies the supplied settings and local Mastra storage credential to anonymous Convex. Omitted settings keep their earlier values. Reconfigure if the local backend is recreated.
4. In **Owner**, choose **Read only** to inspect up to ten messages, or **Draft replies** to request a follow-up. Check the exact channel ID and text before approving. The optional checkbox also authorizes subsequent sends in that run. **Don’t post** skips the send entirely.

The live agent uses Mastra and gpt-4.1-mini. Convex stores suspended state via `@mastra/convex`. A local approval pauses each new draft before Composio can execute a send. The suspended draft must match the stored channel and original text. You can revise up to 3,000 characters before signing. The approval records the revision separately and sends that wording to the same channel. Composio also requires approval on the send tool. A decision and its scheduled resume commit together. A stale or duplicate decision cannot schedule another resume.

## Receipts and sandbox

`lib/receiptFacts.ts` derives Did, Blocked and Failed from ordered events. Approval alone never counts as a successful send. A deterministic summary is available immediately. Setting the Convex variable `RECEIPT_AI_SUMMARY=yes` enables a separate paid summary for live UI runs. Only the calculated facts go to that request. Counts and lists remain code-generated.

Live counts require explicit server configuration. To enable them, configure `SANDBOX_USER_ID` and `SANDBOX_CHANNEL_ID` for a throwaway Composio connection with fictional messages, supply `COMPOSIO_API_KEY`, and set `RECEIPT_SANDBOX=yes` in Convex. It can read a message count only. Each browser ID gets two requests per hour, with a shared cap of twenty per hour because browser IDs can be reset. If the read is unavailable or rate-limited, visitors can still make decisions using labeled sample data. No owner channel is used as a fallback.

## Checks

- `npm test` runs offline Mastra approval, receipt and sandbox tests.
- `CHECK_LOCAL_STORAGE=yes npm test` exercises Mastra suspend and resume with anonymous Convex storage and mocked providers.
- `npm run check:local` requires a configured local backend. It verifies access controls, consumes two local sandbox rate-limit slots without calling Slack, and creates a rehearsal with duplicate decision attempts.
- `npm run build` type-checks and builds the frontend. `npx tsc --noEmit -p tsconfig.json` checks backend and scripts.

The older script checks require local admin access. `scripts/06-live-run.ts` defaults to denial. Only `scripts/07-approve-test.ts` is intended for an explicitly authorized real test post. Never publish the local admin credential, connection links or passphrase.

See [the plan](docs/plan.md) and [build log](hackathon.md).

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const find = "SLACK_FIND_CHANNELS";
const read = "SLACK_FETCH_CONVERSATION_HISTORY";
const send = "SLACK_SEND_MESSAGE";
const draft = "The new checkout flow is on staging. Could you try it on mobile before Thursday’s review?";

const steps = [
  { kind: "tool_call", toolSlug: find, summary: "Looking for #launch", status: "running" },
  { kind: "tool_result", toolSlug: find, summary: "Found the launch channel", status: "completed" },
  { kind: "tool_call", toolSlug: read, summary: "Reading recent messages", status: "running" },
  { kind: "tool_result", toolSlug: read, summary: "Found one open question in 12 messages", status: "completed",
    argsPreview: "Sam asked, “Where can I test the new checkout flow?”" },
  { kind: "tool_call", toolSlug: send, summary: "Prepared a reply to Sam", status: "running", argsPreview: draft },
  { kind: "approval_requested", toolSlug: send, summary: "Waiting for approval to post in #launch", status: "pending", argsPreview: draft },
];

// A read-only fixture. No agent, approval secret, or Slack connection is involved.
export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    const runId = await ctx.db.insert("runs", {
      prompt: "Reply to unanswered questions in #launch",
      status: "running", startedAt: Date.now(), model: "demo",
    });
    await ctx.scheduler.runAfter(0, internal.demo.advance, { runId, index: 0 });
  },
});

export const advance = internalMutation({
  args: { runId: v.id("runs"), index: v.number() },
  handler: async (ctx, { runId, index }) => {
    await ctx.db.insert("events", { runId, seq: index + 1, ts: Date.now(), ...steps[index] });
    if (index === steps.length - 1) {
      await ctx.db.patch(runId, { status: "waiting_approval" });
    } else {
      await ctx.scheduler.runAfter(1400, internal.demo.advance, { runId, index: index + 1 });
    }
  },
});

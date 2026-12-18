import { action, internalMutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { receiptFacts } from "../lib/receiptFacts";

const read = "SLACK_FETCH_CONVERSATION_HISTORY";
const send = "SLACK_SEND_MESSAGE";
const message = "Sam, the checkout build is on staging. Can you try it on mobile before Thursday’s review?";
const channel = "#launch";

// Only these three whitelisted events were recorded from the M2 test.
// The draft and denial are synthetic. Never read private runs for public playback.
const events = [
  { seq: 1, offsetMs: 143, kind: "started", summary: "Connecting to the Slack test channel" },
  { seq: 2, offsetMs: 2510, kind: "tool_call", toolSlug: read, status: "running", summary: "Reading the Slack test channel" },
  { seq: 3, offsetMs: 3039, kind: "tool_result", toolSlug: read, status: "completed", summary: "Read 10 messages" },
  { seq: 4, offsetMs: 4100, kind: "tool_call", toolSlug: send, status: "running", summary: "Drafted a reply to Sam", argsPreview: message },
  { seq: 5, offsetMs: 4800, kind: "approval_requested", toolSlug: send, status: "pending", summary: "Waiting for approval to post in #launch", argsPreview: message },
  { seq: 6, offsetMs: 10200, kind: "approval_decided", toolSlug: send, status: "denied", summary: "You denied the reply to Sam" },
  { seq: 7, offsetMs: 10800, kind: "tool_result", toolSlug: send, status: "denied", summary: "Nothing was sent to #launch" },
];

function sandboxEnabled() {
  return process.env.RECEIPT_SANDBOX === "yes" &&
    !!process.env.SANDBOX_USER_ID && !!process.env.SANDBOX_CHANNEL_ID && !!process.env.COMPOSIO_API_KEY;
}

export const get = query({
  args: {},
  handler: () => ({ sandboxEnabled: sandboxEnabled(), prompt: "Follow up on Sam’s checkout question in #launch", events, message, channel, receipt: receiptFacts(events) }),
});

// Visitor IDs can be reset. Bound total external calls independently, in the
// same transaction, and avoid creating a record when the global budget is full.
export const reserve = internalMutation({
  args: { visitor: v.string() },
  handler: async (ctx, { visitor }) => {
    const now = Date.now();
    const entries = [];
    for (const [key, limit] of [["global", 20], [visitor, 2]] as const) {
      const row = await ctx.db.query("sandboxLimits").withIndex("by_key", q => q.eq("key", key)).unique();
      if (row && now - row.startedAt < 3600000 && row.count >= limit) return false;
      entries.push({ key, row });
    }
    for (const { key, row } of entries) {
      if (!row) await ctx.db.insert("sandboxLimits", { key, startedAt: now, count: 1 });
      else if (now - row.startedAt >= 3600000) await ctx.db.patch(row._id, { startedAt: now, count: 1 });
      else await ctx.db.patch(row._id, { count: row.count + 1 });
    }
    return true;
  },
});

export const trySandbox = action({
  args: { visitor: v.string() },
  handler: async (ctx, { visitor }): Promise<string> => {
    if (!/^[a-f0-9-]{36}$/i.test(visitor)) return "Please reload to try the sandbox.";
    if (!sandboxEnabled()) return "Live sandbox is off. The replay is still available.";
    if (!await ctx.runMutation(internal.replay.reserve, { visitor })) return "Sandbox limit reached. Try again in an hour.";
    return ctx.runAction(internal.sandbox.read, {});
  },
});

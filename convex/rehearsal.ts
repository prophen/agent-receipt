import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const drafts = [
  "Sam, you can test the new checkout on staging. Please try it on mobile before Thursday’s review.",
  "Jo, I added the guest checkout steps to the test plan. Can you check the confirmation screen?",
  "Lee, let’s publish the launch notes today before the review.",
];
const channel = "#launch";
const send = "SLACK_SEND_MESSAGE";
const read = "SLACK_FETCH_CONVERSATION_HISTORY";

// This path exercises real approvals and receipts without a provider session.
export const advance = internalMutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get(runId);
    if (run?.mode !== "rehearsal" || !["running", "queued"].includes(run.status)) return;
    const approvals = await ctx.db.query("approvals").withIndex("by_run", q => q.eq("runId", runId)).collect();
    const events = await ctx.db.query("events").withIndex("by_run_seq", q => q.eq("runId", runId)).collect();
    let seq = events.length;
    const log = (kind: string, status: string, summary: string, toolSlug = send, argsPreview?: string) =>
      ctx.db.insert("events", { runId, seq: ++seq, ts: Date.now(), kind, status, summary, toolSlug, argsPreview });

    if (seq === 0) {
      await ctx.db.patch(runId, { status: "running" });
      await log("tool_call", "running", "Checking #launch for open questions", read);
    } else {
      if (seq === 1) await log("tool_result", "completed", "Simulated read", read);
      const last = approvals.at(-1);
      if (events.at(-1)?.kind === "approval_decided") {
        if (last?.status === "denied") await log("tool_result", "denied", "You denied this message. It wasn’t sent.");
        else await log("tool_result", "completed", "Simulated send");
      }
      const index = events.filter(e => e.kind === "tool_call" && e.toolSlug === send).length;
      if (index >= drafts.length) {
        const blocked = approvals.filter(a => a.status === "denied").length;
        const lastText = blocked > 0
          ? `You denied ${blocked} of the three replies. Nothing was posted to Slack during this rehearsal.`
          : "All three replies were allowed in this rehearsal. Nothing was posted to Slack.";
        await ctx.db.patch(runId, { status: "completed", finishedAt: Date.now(), lastText });
        await ctx.scheduler.runAfter(0, internal.receipts.create, { runId });
        return;
      }
      const message = drafts[index];
      await log("tool_call", "running", `Drafted reply ${index + 1} of 3`, send, message);
      if (last?.status === "always_approved") {
        await log("tool_result", "completed", "Simulated send", send, message);
      } else {
        await ctx.db.insert("approvals", {
          runId, toolSlug: send, humanMessage: "Post a simulated reply in #launch?",
          argsPreview: JSON.stringify({ channel, markdown_text: message }), status: "pending",
        });
        await log("approval_requested", "pending", "Waiting for your decision", send, message);
        await ctx.db.patch(runId, { status: "waiting_approval" });
        return;
      }
    }
    await ctx.scheduler.runAfter(850, internal.rehearsal.advance, { runId });
  },
});

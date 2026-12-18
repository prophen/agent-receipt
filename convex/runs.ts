import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { mutation, query, internalMutation, internalQuery } from "./_generated/server";

export const create = mutation({
  args: { prompt: v.string() },
  handler: async (ctx, { prompt }) => ctx.db.insert("runs", { prompt, status: "queued", startedAt: Date.now() }),
});

export const setStatus = internalMutation({
  args: { runId: v.id("runs"), status: v.string(), mastraRunId: v.optional(v.string()), lastText: v.optional(v.string()), composioSessionId: v.optional(v.string()) },
  handler: async (ctx, { runId, status, mastraRunId, lastText, composioSessionId }) => {
    const patch: Record<string, unknown> = { status };
    if (mastraRunId) patch.mastraRunId = mastraRunId;
    if (lastText !== undefined) patch.lastText = lastText;
    if (composioSessionId) patch.composioSessionId = composioSessionId;
    if (status === "completed" || status === "failed") patch.finishedAt = Date.now();
    await ctx.db.patch(runId, patch as any);
  },
});

export const appendEvent = internalMutation({
  args: { runId: v.id("runs"), kind: v.string(), summary: v.string(), toolSlug: v.optional(v.string()),
    status: v.optional(v.string()), argsPreview: v.optional(v.string()), risk: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const last = await ctx.db.query("events").withIndex("by_run_seq", (q) => q.eq("runId", a.runId)).order("desc").first();
    await ctx.db.insert("events", { ...a, seq: (last?.seq ?? 0) + 1, ts: Date.now() });
  },
});

export const createApproval = internalMutation({
  args: { runId: v.id("runs"), toolCallId: v.optional(v.string()), toolSlug: v.string(), humanMessage: v.string(),
    argsPreview: v.string(), requestState: v.optional(v.string()), questionIds: v.array(v.string()), fullArgs: v.any() },
  handler: async (ctx, a) => {
    const approvalId = await ctx.db.insert("approvals", { runId: a.runId, toolCallId: a.toolCallId, toolSlug: a.toolSlug,
      humanMessage: a.humanMessage, argsPreview: a.argsPreview, status: "pending" });
    await ctx.db.insert("approvalSecrets", { approvalId, requestState: a.requestState, questionIds: a.questionIds, fullArgs: a.fullArgs });
    return approvalId;
  },
});

// What the phone calls. Public. Never touches approvalSecrets.
export const decide = mutation({
  args: { approvalId: v.id("approvals"), decision: v.union(v.literal("approved"), v.literal("always_approved"), v.literal("denied")) },
  handler: async (ctx, { approvalId, decision }) => {
    const ap = await ctx.db.get(approvalId);
    if (!ap || ap.status !== "pending") throw new Error("approval not pending");
    await ctx.db.patch(approvalId, { status: decision, decidedAt: Date.now() });
    const last = await ctx.db.query("events").withIndex("by_run_seq", (q) => q.eq("runId", ap.runId)).order("desc").first();
    await ctx.db.insert("events", { runId: ap.runId, seq: (last?.seq ?? 0) + 1, ts: Date.now(), kind: "approval_decided",
      toolSlug: ap.toolSlug, status: decision, summary: "You chose: " + decision });
  },
});

export const getApprovalInternal = internalQuery({
  args: { approvalId: v.id("approvals") },
  handler: async (ctx, { approvalId }) => {
    const approval = await ctx.db.get(approvalId);
    const secret = await ctx.db.query("approvalSecrets").withIndex("by_approval", (q) => q.eq("approvalId", approvalId)).first();
    return { approval, secret };
  },
});

export const getRun = query({ args: { runId: v.id("runs") }, handler: async (ctx, { runId }) => ctx.db.get(runId) });
export const listEvents = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => ctx.db.query("events").withIndex("by_run_seq", (q) => q.eq("runId", runId)).collect(),
});
export const listApprovals = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => ctx.db.query("approvals").withIndex("by_run", (q) => q.eq("runId", runId)).collect(),
});

// Only return the fields needed for the local activity feed.
export const latest = query({
  args: {},
  handler: async (ctx) => {
    const run = await ctx.db.query("runs").order("desc").first();
    if (!run) return null;
    const { _id, prompt, status, startedAt, model } = run;
    return { _id, prompt, status, startedAt, lastText: run.lastText, demo: model === "demo" };
  },
});

function setupIssue() {
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.CONVEX_CLOUD_URL ?? "")) {
    return "Live tasks require local Convex.";
  }
  const missing = ["OPENAI_API_KEY", "COMPOSIO_API_KEY", "TEST_CHANNEL_ID", "COMPOSIO_USER_ID", "RECEIPT_ADMIN_KEY"]
    .filter(name => !process.env[name]);
  return missing.length ? "Missing " + missing.join(", ") + ". Run npm run configure with your local settings." : null;
}

export const setup = query({ args: {}, handler: () => setupIssue() });

// Creation and scheduling commit together, even if the tab closes immediately.
export const submit = mutation({
  args: { prompt: v.string() },
  handler: async (ctx, { prompt }) => {
    const task = prompt.trim();
    if (!task || task.length > 500) throw new ConvexError("Enter a task of 1–500 characters.");
    const issue = setupIssue();
    if (issue) throw new ConvexError(issue);
    const latest = await ctx.db.query("runs").order("desc").first();
    if (latest && ["queued", "running"].includes(latest.status)) {
      throw new ConvexError("Wait for the current run to finish.");
    }
    const runId = await ctx.db.insert("runs", {
      prompt: task, model: "openai/gpt-4.1-mini", status: "queued", startedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.agent.readChannel, { runId, prompt: task });
    return runId;
  },
});

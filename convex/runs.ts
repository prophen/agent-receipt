import { validDraft } from "../lib/draft";
import { isOwner, requireOwner } from "./owner";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { mutation, query, internalMutation, internalQuery } from "./_generated/server";

export const create = internalMutation({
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
    if (patch.finishedAt) await ctx.scheduler.runAfter(0, internal.receipts.create, { runId });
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
  args: { owner: v.string(), approvalId: v.id("approvals"), editedText: v.optional(v.string()), decision: v.union(v.literal("approved"), v.literal("always_approved"), v.literal("denied")) },
  handler: async (ctx, { owner, approvalId, decision, editedText }) => {
    requireOwner(owner);
    const ap = await ctx.db.get(approvalId);
    if (!ap || ap.status !== "pending") throw new ConvexError("This request was already decided.");
    const run = await ctx.db.get(ap.runId);
    if (!run || run.status !== "waiting_approval") throw new ConvexError("This run isn’t waiting for approval.");
    if (editedText !== undefined && (decision === "denied" || ap.toolSlug !== "SLACK_SEND_MESSAGE" ||
        (run.mode !== "reply" && run.mode !== "rehearsal") || !validDraft(editedText))) {
      throw new ConvexError("Invalid draft edit.");
    }
    await ctx.db.patch(approvalId, { status: decision, editedText, decidedAt: Date.now() });
    const last = await ctx.db.query("events").withIndex("by_run_seq", (q) => q.eq("runId", ap.runId)).order("desc").first();
    await ctx.db.insert("events", { runId: ap.runId, seq: (last?.seq ?? 0) + 1, ts: Date.now(), kind: "approval_decided",
      toolSlug: ap.toolSlug, argsPreview: editedText, status: decision, summary: decision === "denied" ? "You denied this message" :
        decision === "approved" ? "You approved this message" : "You allowed this tool for this run" });
    if (run.mode === "reply" || run.mode === "rehearsal") {
      await ctx.db.patch(run._id, { status: "running" });
      if (run.mode === "reply") {
        await ctx.scheduler.runAfter(0, internal.agent.resumeApprovalTask, { runId: run._id, approvalId });
      } else {
        await ctx.scheduler.runAfter(400, internal.rehearsal.advance, { runId: run._id });
      }
    }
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

export const resumeContext = internalQuery({
  args: { runId: v.id("runs"), approvalId: v.id("approvals") },
  handler: async (ctx, { runId, approvalId }) => {
    const run = await ctx.db.get(runId);
    const approval = await ctx.db.get(approvalId);
    if (run?.mode !== "reply" || run.status !== "running" || approval?.runId !== runId ||
        !["approved", "denied", "always_approved"].includes(approval.status)) return null;
    const prior = await ctx.db.query("approvals").withIndex("by_run", q => q.eq("runId", runId)).collect();
    return { run, approval, deniedPreviews: prior.filter(a => a.status === "denied").map(a => a.argsPreview) };
  },
});

export const getRun = internalQuery({ args: { runId: v.id("runs") }, handler: async (ctx, { runId }) => ctx.db.get(runId) });

const runArgs = { runId: v.id("runs"), owner: v.string() };
export const listEvents = query({
  args: runArgs,
  handler: async (ctx, { owner, runId }) => {
    requireOwner(owner);
    return ctx.db.query("events").withIndex("by_run_seq", q => q.eq("runId", runId)).collect();
  },
});
export const listApprovals = query({
  args: runArgs,
  handler: async (ctx, { owner, runId }) => {
    requireOwner(owner);
    const rows = await ctx.db.query("approvals").withIndex("by_run", q => q.eq("runId", runId)).collect();
    return rows.map(row => {
      let channel: string | undefined;
      let message: string | undefined;
      try {
        const args = JSON.parse(row.argsPreview);
        if (typeof args.channel === "string" && typeof args.markdown_text === "string") {
          channel = args.channel;
          message = args.markdown_text;
        }
      } catch { /* Old script runs may have truncated previews. */ }
      return { ...row, channel, message };
    });
  },
});

// Only return the fields needed for the local activity feed.
export const latest = query({
  args: { owner: v.string() },
  handler: async (ctx, { owner }) => {
    requireOwner(owner);
    const run = await ctx.db.query("runs").order("desc").first();
    if (!run) return null;
    const { _id, prompt, status, startedAt, model } = run;
    return { _id, prompt, status, startedAt, lastText: run.lastText, mode: run.mode, demo: model === "demo" };
  },
});

function setupIssue() {
  const missing = ["OPENAI_API_KEY", "COMPOSIO_API_KEY", "TEST_CHANNEL_ID", "COMPOSIO_USER_ID", "RECEIPT_ADMIN_KEY"]
    .filter(name => !process.env[name]);
  return missing.length ? "Missing " + missing.join(", ") + ". Run npm run configure with your local settings." : null;
}

export const setup = query({ args: { owner: v.string() }, handler: (_, { owner }) => isOwner(owner) ? setupIssue() : "Invalid passphrase" });

// Creation and scheduling commit together, even if the tab closes immediately.
export const submit = mutation({
  args: { owner: v.string(), prompt: v.string(), mode: v.union(v.literal("read"), v.literal("reply"), v.literal("rehearsal")) },
  handler: async (ctx, { owner, prompt, mode }) => {
    requireOwner(owner);
    const task = prompt.trim();
    if (!task || task.length > 500) throw new ConvexError("Enter a task of 1–500 characters.");
    const issue = setupIssue();
    if (mode !== "rehearsal" && issue) throw new ConvexError(issue);
    const latest = await ctx.db.query("runs").order("desc").first();
    if (latest?.mode && ["queued", "running", "waiting_approval"].includes(latest.status)) {
      throw new ConvexError("Wait for the current run to finish.");
    }
    const runId = await ctx.db.insert("runs", {
      prompt: task, mode, model: mode === "rehearsal" ? "rehearsal" : "openai/gpt-4.1-mini", status: "queued", startedAt: Date.now(),
    });
    if (mode === "rehearsal") await ctx.scheduler.runAfter(0, internal.rehearsal.advance, { runId });
    else await ctx.scheduler.runAfter(0, mode === "reply" ? internal.agent.startApprovalTask : internal.agent.readChannel, { runId, prompt: task });
    return runId;
  },
});

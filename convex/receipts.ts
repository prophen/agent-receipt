import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, query } from "./_generated/server";
import { requireOwner } from "./owner";
import { receiptFacts } from "../lib/receiptFacts";

export const get = query({
  args: { owner: v.string(), runId: v.id("runs") },
  handler: async (ctx, { owner, runId }) => {
    requireOwner(owner);
    return ctx.db.query("receipts").withIndex("by_run", q => q.eq("runId", runId)).unique();
  },
});

export const create = internalMutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get(runId);
    if (!run || !["completed", "failed", "cancelled"].includes(run.status)) return;
    // Concurrent finish notifications must not create a second receipt or model request.
    const existing = await ctx.db.query("receipts").withIndex("by_run", q => q.eq("runId", runId)).unique();
    if (existing) return;
    const events = await ctx.db.query("events").withIndex("by_run_seq", q => q.eq("runId", runId)).collect();
    const facts = receiptFacts(events, run.mode === "rehearsal");
    const receiptId = await ctx.db.insert("receipts", { runId, ...facts });
    if ((run.mode === "read" || run.mode === "reply") && run.model === "openai/gpt-4.1-mini" &&
        process.env.RECEIPT_AI_SUMMARY === "yes" && process.env.OPENAI_API_KEY) {
      const { did, blocked, failed, counts } = facts;
      await ctx.scheduler.runAfter(0, internal.receipts.summarize, {
        receiptId, facts: JSON.stringify({ did, blocked, failed, counts }),
      });
    }
  },
});

export const summarize = internalAction({
  args: { receiptId: v.id("receipts"), facts: v.string() },
  handler: async (ctx, { receiptId, facts }) => {
    const key = process.env.OPENAI_API_KEY;
    if (!key || process.env.RECEIPT_AI_SUMMARY !== "yes") return;
    // The deterministic summary remains visible if the provider is unavailable.
    let summaryText: string;
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: "gpt-4.1-mini", temperature: 0, max_completion_tokens: 100, store: false,
          messages: [
            { role: "system", content: "Write two or three short plain sentences about only these recorded outcomes. Preserve counts. The agent did completed actions. The user blocked actions. Never say a blocked or failed message was sent. Do not infer causes." },
            { role: "user", content: facts },
          ],
        }),
      });
      if (!response.ok) return;
      const choice = (await response.json()).choices?.[0];
      if (choice?.finish_reason !== "stop" || typeof choice.message?.content !== "string") return;
      summaryText = choice.message.content.trim();
      if (summaryText.length > 500 || !/^(?:[^.!?]+[.!?]\s*){2,3}$/.test(summaryText)) return;
    } catch {
      return;
    }
    await ctx.runMutation(internal.receipts.saveSummary, { receiptId, summaryText });
  },
});

export const saveSummary = internalMutation({
  args: { receiptId: v.id("receipts"), summaryText: v.string() },
  handler: async (ctx, { receiptId, summaryText }) => {
    await ctx.db.patch(receiptId, { summaryText });
  },
});

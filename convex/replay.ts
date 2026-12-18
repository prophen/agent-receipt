import { action, internalMutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { recording } from "../lib/recording";

function sandboxEnabled() {
  return process.env.RECEIPT_SANDBOX === "yes" &&
    !!process.env.SANDBOX_USER_ID && !!process.env.SANDBOX_CHANNEL_ID && !!process.env.COMPOSIO_API_KEY;
}

export const get = query({
  args: {},
  handler: () => ({ sandboxEnabled: sandboxEnabled(), ...recording }),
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

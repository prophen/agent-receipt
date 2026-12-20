import { internalMutationGeneric } from "convex/server";
import { v } from "convex/values";

// Visitor IDs can be reset. Bound total external calls independently, in the
// same transaction, and avoid creating a record when the global budget is full.
export const reserve = internalMutationGeneric({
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

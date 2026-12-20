import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  sandboxLimits: defineTable({
    key: v.string(),
    startedAt: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),
});

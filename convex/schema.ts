import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  mastraThreadsTable, mastraMessagesTable, mastraResourcesTable,
  mastraWorkflowSnapshotsTable, mastraScoresTable, mastraObservationalMemoryTable,
  mastraVectorIndexesTable, mastraVectorsTable, mastraDocumentsTable,
} from "@mastra/convex/schema";

export default defineSchema({
  // Mastra storage tables
  mastra_threads: mastraThreadsTable,
  mastra_messages: mastraMessagesTable,
  mastra_resources: mastraResourcesTable,
  mastra_workflow_snapshots: mastraWorkflowSnapshotsTable,
  mastra_scorers: mastraScoresTable,
  mastra_observational_memory: mastraObservationalMemoryTable,
  mastra_vector_indexes: mastraVectorIndexesTable,
  mastra_vectors: mastraVectorsTable,
  mastra_documents: mastraDocumentsTable,

  // Agent Receipt tables
  runs: defineTable({
    prompt: v.string(),
    mode: v.optional(v.union(v.literal("read"), v.literal("reply"), v.literal("rehearsal"))),
    status: v.union(v.literal("queued"), v.literal("running"), v.literal("waiting_approval"),
      v.literal("completed"), v.literal("failed"), v.literal("cancelled")),
    mastraRunId: v.optional(v.string()),
    composioSessionId: v.optional(v.string()),
    model: v.optional(v.string()),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    lastText: v.optional(v.string()),
  }),
  events: defineTable({
    runId: v.id("runs"),
    seq: v.number(),
    ts: v.number(),
    kind: v.string(),
    toolSlug: v.optional(v.string()),
    risk: v.optional(v.string()),
    status: v.optional(v.string()),
    summary: v.string(),
    argsPreview: v.optional(v.string()),
  }).index("by_run_seq", ["runId", "seq"]),
  receipts: defineTable({
    runId: v.id("runs"),
    headline: v.string(),
    did: v.array(v.string()),
    blocked: v.array(v.string()),
    failed: v.array(v.string()),
    counts: v.object({ did: v.number(), blocked: v.number(), failed: v.number() }),
    summaryText: v.string(),
  }).index("by_run", ["runId"]),
  sandboxLimits: defineTable({
    key: v.string(),
    startedAt: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),
  approvals: defineTable({
    runId: v.id("runs"),
    toolCallId: v.optional(v.string()),
    toolSlug: v.string(),
    humanMessage: v.string(),
    editedText: v.optional(v.string()),
    argsPreview: v.string(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("always_approved"),
      v.literal("denied"), v.literal("expired")),
    decidedAt: v.optional(v.number()),
  }).index("by_run", ["runId"]).index("by_status", ["status"]),
  // server-only: never exposed through a public query
  approvalSecrets: defineTable({
    approvalId: v.id("approvals"),
    requestState: v.optional(v.string()),
    questionIds: v.array(v.string()),
    fullArgs: v.any(),
  }).index("by_approval", ["approvalId"]),
});

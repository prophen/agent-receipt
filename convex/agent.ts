"use node";
import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { buildAgent, Hooks } from "../lib/agentLib";
import { Composio } from "@composio/core";
import { MastraProvider } from "@composio/mastra";

const common = { runId: v.id("runs"), openaiKey: v.string(), adminKey: v.string(), deploymentUrl: v.string() };

function hooksFor(ctx: any, runId: any): Hooks {
  return {
    log: async (e) => { await ctx.runMutation(internal.runs.appendEvent, { runId, ...e }); },
    createApproval: async (a) => (await ctx.runMutation(internal.runs.createApproval, { runId, ...a })) as string,
    loadApproval: async (approvalId) => {
      const { approval, secret } = await ctx.runQuery(internal.runs.getApprovalInternal, { approvalId });
      return { status: approval.status, requestState: secret?.requestState, questionIds: secret?.questionIds ?? [], fullArgs: secret?.fullArgs };
    },
  };
}

async function finish(ctx: any, runId: any, out: any) {
  const summary = {
    finishReason: out.finishReason, runId: out.runId, text: (out.text ?? "").slice(0, 300),
    suspendPayloadKeys: out.suspendPayload ? Object.keys(out.suspendPayload) : null,
    suspendPayload: out.suspendPayload ?? null,
    toolCalls: (out.toolCalls ?? []).map((t: any) => t.payload?.toolName ?? t.toolName),
    toolResults: (out.toolResults ?? []).map((t: any) => ({ n: t.payload?.toolName ?? t.toolName, r: JSON.stringify(t.payload?.result ?? t.result).slice(0, 160) })),
    usage: out.usage,
  };
  const status = out.finishReason === "suspended" ? "waiting_approval" : "completed";
  await ctx.runMutation(internal.runs.setStatus, { runId, status, mastraRunId: out.runId, lastText: summary.text });
  return summary;
}

export const start = action({
  args: { ...common, prompt: v.string() },
  handler: async (ctx, a) => {
    await ctx.runMutation(internal.runs.setStatus, { runId: a.runId, status: "running" });
    const agent = buildAgent({ runId: a.runId, hooks: hooksFor(ctx, a.runId), deploymentUrl: a.deploymentUrl, adminKey: a.adminKey, openaiKey: a.openaiKey });
    const out: any = await agent.generate(a.prompt, { maxSteps: 6 });
    return await finish(ctx, a.runId, out);
  },
});

export const resume = action({
  args: { ...common, approvalId: v.id("approvals"), mastraRunId: v.string(), toolCallId: v.optional(v.string()) },
  handler: async (ctx, a) => {
    await ctx.runMutation(internal.runs.setStatus, { runId: a.runId, status: "running" });
    const agent = buildAgent({ runId: a.runId, hooks: hooksFor(ctx, a.runId), deploymentUrl: a.deploymentUrl, adminKey: a.adminKey, openaiKey: a.openaiKey });
    const out: any = await agent.resumeGenerate({ approvalId: a.approvalId }, { runId: a.mastraRunId, ...(a.toolCallId ? { toolCallId: a.toolCallId } : {}) } as any);
    return await finish(ctx, a.runId, out);
  },
});

// ---------- LIVE: real Composio Slack session (no mock). The Composio key is an argument here only because this is local dev; move them to Convex env vars before deploying. ----------
const SLACK_TOOLS = ["SLACK_FIND_CHANNELS", "SLACK_FETCH_CONVERSATION_HISTORY", "SLACK_SEND_MESSAGE"];
const INSTRUCTIONS = "You help in a Slack channel. Use the tools. Be brief. When asked to reply, first read the channel history, then post exactly one reply with SLACK_SEND_MESSAGE (markdown_text). Never post more than one message. If a tool result says USER_DENIED, tell the user plainly that they denied the action and that nothing was done; never blame permissions.";

async function liveTools(composioKey: string, userId: string, sessionId?: string) {
  const composio = new Composio({ apiKey: composioKey, provider: new MastraProvider() });
  const session: any = sessionId ? await composio.toolRouter.use(sessionId) : await composio.create(userId, {
    sessionPreset: "direct_tools", toolkits: { enable: ["slack"] },
    tools: { slack: { enable: SLACK_TOOLS, requireApproval: ["SLACK_SEND_MESSAGE"] } },
  } as any);
  const realTools = await session.tools();
  return { session, realTools };
}

export const liveStart = action({
  args: { ...common, composioKey: v.string(), composioUserId: v.string(), prompt: v.string() },
  handler: async (ctx, a) => {
    const { session, realTools } = await liveTools(a.composioKey, a.composioUserId);
    await ctx.runMutation(internal.runs.setStatus, { runId: a.runId, status: "running", composioSessionId: session.sessionId });
    const agent = buildAgent({ runId: a.runId, hooks: hooksFor(ctx, a.runId), deploymentUrl: a.deploymentUrl, adminKey: a.adminKey, openaiKey: a.openaiKey, session, realTools, instructions: INSTRUCTIONS });
    const out: any = await agent.generate(a.prompt, { maxSteps: 6 });
    const sum = await finish(ctx, a.runId, out);
    return { ...sum, composioSessionId: session.sessionId };
  },
});

export const liveResume = action({
  args: { ...common, composioKey: v.string(), composioUserId: v.string(), composioSessionId: v.string(), approvalId: v.id("approvals"), mastraRunId: v.string(), toolCallId: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const { session, realTools } = await liveTools(a.composioKey, a.composioUserId, a.composioSessionId);
    await ctx.runMutation(internal.runs.setStatus, { runId: a.runId, status: "running" });
    const agent = buildAgent({ runId: a.runId, hooks: hooksFor(ctx, a.runId), deploymentUrl: a.deploymentUrl, adminKey: a.adminKey, openaiKey: a.openaiKey, session, realTools, instructions: INSTRUCTIONS });
    const out: any = await agent.resumeGenerate({ approvalId: a.approvalId }, { runId: a.mastraRunId, ...(a.toolCallId ? { toolCallId: a.toolCallId } : {}) } as any);
    return await finish(ctx, a.runId, out);
  },
});

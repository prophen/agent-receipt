import { draftLimit, validDraft } from "./draft";
import { createHash } from "node:crypto";
import { z } from "zod";
import { Agent } from "@mastra/core/agent";
import { Mastra } from "@mastra/core";
import { createTool } from "@mastra/core/tools";
import { ConvexStore } from "@mastra/convex";
import { ComposioToolInputRequiredError, type Composio } from "@composio/core";
import { MastraProvider } from "@composio/mastra";

export type Hooks = {
  log: (e: { kind: string; summary: string; toolSlug?: string; status?: string; argsPreview?: string }) => Promise<void>;
  createApproval: (a: { toolCallId?: string; toolSlug: string; humanMessage: string; argsPreview: string;
    requestState?: string; questionIds: string[]; fullArgs: unknown }) => Promise<string>;
  loadApproval: (approvalId: string) => Promise<{ status: string; editedText?: string; requestState?: string; questionIds: string[]; fullArgs: any }>;
};

// Slugs match the live Composio Slack toolkit (same names in the v3 and v3.1 catalogs, no doubled prefixes):
//   SLACK_FETCH_CONVERSATION_HISTORY (read; arg channel* = channel ID), SLACK_SEND_MESSAGE (send; args channel*, markdown_text).
//   Also: SLACK_FIND_CHANNELS (read; query*), SLACK_LIST_ALL_CHANNELS (read). Other send paths to gate if enabled:
//   SLACK_CHAT_POST_MESSAGE (deprecated), SLACK_SCHEDULE_MESSAGE, SLACK_SEND_EPHEMERAL_MESSAGE.
// To use the real session instead of the mock, pass opts.session from composio.create(...) and omit toolDefs (real tool defs come from session.tools()).
// ---- A mock that behaves like Composio's session.execute for approval-gated tools ----
const canon = (x: any): any => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x;
const h = (x: unknown) => createHash("sha256").update(JSON.stringify(canon(x))).digest("hex").slice(0, 16);
export const mockSession = {
  async execute(slug: string, args: Record<string, unknown>, opts?: { inputResponses?: Record<string, any>; requestState?: string }) {
    if (slug === "SLACK_FETCH_CONVERSATION_HISTORY") {
      const big = (args as any).big ? "x".repeat(1_200_000) : "Can someone confirm the release time? Waiting on a reply.";
      return { resultType: "completed", data: { ok: true, messages: [
        { ts: "1797300001.000100", user: "U_FAKE_A", text: big },
        { ts: "1797300002.000200", user: "U_FAKE_B", text: "Are we still on for the demo on Friday?" } ] } };
    }
    if (slug === "SLACK_SEND_MESSAGE") {
      const id = "elicit_" + h({ slug, args });
      if (!opts?.inputResponses) {
        throw new ComposioToolInputRequiredError("Tool " + slug + " needs approval", {
          inputRequests: { [id]: { type: "elicitation", mode: "form",
            message: "Your agent wants to run the following tool:\n\n" + slug + "(" + JSON.stringify(args) + ")",
            requestedSchema: { type: "object", properties: { decision: { type: "string", title: "Decision",
              oneOf: [{ const: "approve", title: "Approve" }, { const: "always_approve", title: "Always approve" }, { const: "deny", title: "Deny" }] } }, required: ["decision"] } } as any },
          requestState: "rs_" + h({ slug, args, salt: "demo" }),
        });
      }
      if (opts.requestState !== "rs_" + h({ slug, args, salt: "demo" })) throw new Error("requestState mismatch (not round-tripped unchanged)");
      const resp = opts.inputResponses[id];
      const decision = resp?.action === "accept" ? resp.content?.decision : "deny";
      if (decision === "deny") return { resultType: "failed", error: "The user denied this tool call.", data: {} };
      return { resultType: "completed", data: { ok: true, channel: (args as any).channel, ts: "1797300099.000300" } };
    }
    throw new Error("unknown mock tool (mock covers the Slack history and send slugs) " + slug);
  },
};

const mockTools = [
  { slug: "SLACK_FETCH_CONVERSATION_HISTORY", description: "Fetch recent messages from a Slack channel (channel = channel ID). Set big=true only if asked.",
    inputParameters: { type: "object", properties: { channel: { type: "string" }, limit: { type: "number" }, big: { type: "boolean" } }, required: ["channel"] }, outputParameters: { type: "object" } },
  { slug: "SLACK_SEND_MESSAGE", description: "Post a message to a Slack channel (channel = channel ID or name, markdown_text = the message).",
    inputParameters: { type: "object", properties: { channel: { type: "string" }, markdown_text: { type: "string" }, thread_ts: { type: "string" } }, required: ["channel", "markdown_text"] }, outputParameters: { type: "object" } },
];

// Mastra snapshots live in ONE Convex row (1 MiB cap) and a suspend serialized a 1.2 MB tool result to ~6.9 MiB,
// so cap what tools return to the model: long strings cut, arrays capped.
export const trim = (x: any, maxStr = 1500, maxArr = 25): any =>
  typeof x === "string" ? (x.length > maxStr ? x.slice(0, maxStr) + "...[truncated " + (x.length - maxStr) + " chars]" : x)
  : Array.isArray(x) ? x.slice(0, maxArr).map((v) => trim(v, maxStr, maxArr))
  : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, trim(v, maxStr, maxArr)])) : x;

const preview = (x: unknown) => JSON.stringify(x).slice(0, 300);

// Tools come from the REAL MastraProvider.wrapTool; the executeTool adapter is what a real session would give it.
export function buildTools(runId: string, hooks: Hooks, session: any = mockSession, toolDefs: any[] = mockTools, realTools?: Record<string, any>) {
  const provider = new MastraProvider();
  const executeTool = async (slug: string, input: Record<string, unknown>) => {
    const r = await session.execute(slug, input); // no options: exactly what MastraProvider does
    return { data: r.data, error: r.error ?? null, successful: r.resultType === "completed" };
  };
  const tools: Record<string, any> = {};
  const defs = realTools ? Object.keys(realTools).map((slug) => ({ slug, description: realTools[slug].description ?? slug })) : toolDefs;
  for (const def of defs) {
    // realTools: the provider-wrapped Mastra tools straight from composioSession.tools(); otherwise wrap the mock defs ourselves.
    const base: any = realTools ? realTools[def.slug] : provider.wrapTool(def, executeTool as any);
    tools[def.slug] = createTool({
      id: def.slug, description: def.description,
      inputSchema: base.inputSchema, outputSchema: z.any(),
      suspendSchema: z.object({ approvalId: z.string(), message: z.string() }),
      resumeSchema: z.object({ approvalId: z.string() }),
      execute: async (input: any, ctx: any) => {
        const resume = (ctx?.agent?.resumeData ?? ctx?.resumeData) as { approvalId: string } | undefined;
        if (resume) {
          const { status, requestState, questionIds, fullArgs } = await hooks.loadApproval(resume.approvalId);
          if (!["approved", "always_approved", "denied"].includes(status) || !questionIds.length) throw new Error("Missing decision");
          const decision = status === "denied" ? "deny" : status === "always_approved" ? "always_approve" : "approve";
          const inputResponses = Object.fromEntries(questionIds.map((q) => [q, { action: "accept", content: { decision } }]));
          let r: any;
          try { r = await session.execute(def.slug, fullArgs, { inputResponses, requestState }); }
          catch (err) { await hooks.log({ kind: "error", toolSlug: def.slug, status: "failed", summary: "resume execute threw: " + String(err).slice(0, 300) }); throw err; }
          await hooks.log({ kind: "tool_result", toolSlug: def.slug, status: r.resultType, summary: def.slug + " -> " + r.resultType + (r.error ? " (" + r.error + ")" : ""), argsPreview: preview(r.data) });
          const userDenied = status === "denied" || /user (denied|declined)/i.test(String(r.error ?? ""));
          if (userDenied && r.resultType !== "completed") {
            // Say it plainly so the model reports a user decision, not a permissions problem.
            return { data: {}, error: "USER_DENIED: The user reviewed this action and chose to deny it, so it was NOT performed. Tell the user plainly that they denied the action. Do not retry it and do not describe this as a permission or access problem.", successful: false };
          }
          return { data: trim(r.data), error: r.error ?? null, successful: r.resultType === "completed" };
        }
        await hooks.log({ kind: "tool_call", toolSlug: def.slug, status: "running", summary: "Agent called " + def.slug, argsPreview: preview(input) });
        try {
          const out = await base.execute(input, ctx);
          await hooks.log({ kind: "tool_result", toolSlug: def.slug, status: "completed", summary: def.slug + " ok", argsPreview: preview(out).slice(0, 200) });
          return trim(out);
        } catch (e) {
          if (e instanceof ComposioToolInputRequiredError) {
            const approvalId = await hooks.createApproval({ toolCallId: ctx?.agent?.toolCallId, toolSlug: def.slug,
              humanMessage: Object.values(e.inputRequests)[0]?.message ?? "approval needed", argsPreview: preview(input),
              requestState: e.requestState, questionIds: Object.keys(e.inputRequests), fullArgs: input });
            await hooks.log({ kind: "approval_requested", toolSlug: def.slug, status: "pending", summary: "Waiting for your OK: " + def.slug, argsPreview: preview(input) });
            return await ctx.agent.suspend({ approvalId, message: "approval needed" });
          }
          throw e;
        }
      },
    } as any);
  }
  return tools;
}

export function buildAgent(opts: { runId: string; hooks: Hooks; deploymentUrl: string; adminKey: string; openaiKey: string; session?: any; toolDefs?: any[]; realTools?: Record<string, any>; tools?: Record<string, any>; instructions?: string }) {
  const agent = new Agent({
    id: "receipt-agent", name: "receipt-agent",
    instructions: opts.instructions ?? "You help in a Slack channel. If a tool result says USER_DENIED, tell the user plainly that they denied the action and that nothing was done; never blame permissions. Use the tools. When asked to follow up, read the channel history first (channel C_TEST_CHANNEL), then post one short reply message per request. Be brief.",
    model: { id: "openai/gpt-4.1-mini", apiKey: opts.openaiKey } as any,
    tools: opts.tools ?? buildTools(opts.runId, opts.hooks, opts.session, opts.toolDefs, opts.realTools),
  });
  const mastra = new Mastra({
    agents: { receiptAgent: agent },
    storage: new ConvexStore({ id: "convex-storage", deploymentUrl: opts.deploymentUrl, adminAuthToken: opts.adminKey }),
  });
  return mastra.getAgent("receiptAgent");
}

export const HISTORY = "SLACK_FETCH_CONVERSATION_HISTORY";
export const SEND = "SLACK_SEND_MESSAGE";
type SlackSession = Pick<Awaited<ReturnType<Composio["create"]>>, "execute">;
type Draft = { channel: string; markdown_text: string };

// No Composio send call, even an approval probe, until the local card is approved.
// Some sessions remember always_approve and therefore skip the provider form.
async function sendApproved(session: SlackSession, args: Draft, always: boolean) {
  try {
    return await session.execute(SEND, args);
  } catch (error) {
    if (!(error instanceof ComposioToolInputRequiredError)) throw error;
    const requests = Object.entries(error.inputRequests);
    const [id, form] = requests[0] ?? [];
    const challenge = z.object({ properties: z.object({ decision: z.object({}) }) });
    if (requests.length !== 1 || form.mode !== "form" || !challenge.safeParse(form.requestedSchema).success) {
      throw new Error("Unexpected approval challenge");
    }
    return session.execute(SEND, args, {
      requestState: error.requestState,
      inputResponses: { [id]: { action: "accept", content: { decision: always ? "always_approve" : "approve" } } },
    });
  }
}

export const DENIED_TEXT = "You denied this message. It wasn’t sent.";

export function slackTools(session: SlackSession, hooks: Hooks, channel: string, resume?: {
  approvalId: string; deniedPreviews: string[];
}) {
  if (!channel) throw new Error("Missing test channel");
  const state = { pending: false, failed: false, denied: false, resumed: false, always: false };
  let expectedApproval = resume?.approvalId;
  const blocked = new Set(resume?.deniedPreviews ?? []);
  const denied = { successful: false, error: "USER_DENIED: " + DENIED_TEXT + " Do not retry this message." };
  const history = createTool({
    id: HISTORY, description: "Read the last ten messages in the test channel.",
    inputSchema: z.object({}),
    execute: async () => {
      await hooks.log({ kind: "tool_call", toolSlug: HISTORY, status: "running", summary: "Reading the Slack test channel" });
      try {
        const result = await session.execute(HISTORY, { channel, limit: 10 });
        const data = result.data as any;
        const messages = data?.messages ?? data?.data?.messages;
        if (result.resultType !== "completed" || !Array.isArray(messages)) throw new Error("History unavailable");
        await hooks.log({ kind: "tool_result", toolSlug: HISTORY, status: "completed",
          summary: `Read ${messages.length} message${messages.length === 1 ? "" : "s"}` });
        return trim({ messages: messages.map(({ text, ts }) => ({ text, ts })) });
      } catch {
        state.failed = true;
        await hooks.log({ kind: "tool_result", toolSlug: HISTORY, status: "failed", summary: "Couldn’t read the test channel." });
        return { successful: false, error: "History unavailable. Stop." };
      }
    },
  });

  const send = createTool({
    id: SEND, description: "Request approval to post one exact message in the test channel.",
    inputSchema: z.object({ markdown_text: z.string().min(1).max(draftLimit) }),
    suspendSchema: z.object({ approvalId: z.string(), message: z.string() }),
    resumeSchema: z.object({ approvalId: z.string() }),
    execute: async ({ markdown_text }, ctx) => {
      const args = { channel, markdown_text };
      const argsPreview = JSON.stringify(args);
      const agent = ctx?.agent;
      const decision = agent?.resumeData ?? ctx?.resumeData;
      if (state.failed || state.pending || !agent || !markdown_text.trim()) throw new Error("Invalid send");
      if (decision) {
        if (!expectedApproval || decision.approvalId !== expectedApproval) throw new Error("Invalid resume");
        expectedApproval = undefined;
        const { fullArgs, status, editedText } = await hooks.loadApproval(decision.approvalId);
        if (fullArgs.channel !== channel || fullArgs.markdown_text !== markdown_text) throw new Error("Approval no longer matches this draft");
        if (status === "denied") {
          state.resumed = true;
          blocked.add(argsPreview);
          state.denied = true;
          await hooks.log({ kind: "tool_result", toolSlug: SEND, status: "denied", summary: DENIED_TEXT });
          return denied;
        }
        if (status !== "approved" && status !== "always_approved") throw new Error("Missing decision");
        if (editedText !== undefined) {
          if (!validDraft(editedText)) throw new Error("Invalid draft edit");
          args.markdown_text = editedText;
        }
        if (blocked.has(argsPreview) || blocked.has(JSON.stringify(args))) throw new Error("Message already denied");
        state.resumed = true;
        state.always = status === "always_approved";
      } else {
        if (blocked.has(argsPreview)) return denied;
        if (!state.always) state.pending = true;
        await hooks.log({ kind: "tool_call", toolSlug: SEND, status: "running", summary: "Drafted a Slack message", argsPreview });
        if (!state.always) {
          const approvalId = await hooks.createApproval({ toolCallId: agent.toolCallId, toolSlug: SEND,
            humanMessage: markdown_text, argsPreview, questionIds: [], fullArgs: args });
          await hooks.log({ kind: "approval_requested", toolSlug: SEND, status: "pending",
            summary: "Waiting for approval to post in the test channel", argsPreview });
          return agent.suspend({ approvalId, message: "approval needed" });
        }
      }
      try {
        const result = await sendApproved(session, args, state.always);
        if (result.resultType !== "completed" || result.error) throw new Error("Send failed");
      } catch {
        state.failed = true;
        await hooks.log({ kind: "tool_result", toolSlug: SEND, status: "failed", summary: "Couldn’t confirm the Slack send." });
        return { successful: false, error: "Send unconfirmed. Do not retry." };
      }
      await hooks.log({ kind: "tool_result", toolSlug: SEND, status: "completed", summary: "Sent a message to the test channel" });
      return { successful: true };
    },
  });
  return { state, tools: { [HISTORY]: history, [SEND]: send } };
}

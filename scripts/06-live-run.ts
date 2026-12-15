import { ConvexHttpClient } from "convex/browser";
import { readFileSync } from "node:fs";
import { Composio } from "@composio/core";
import { api } from "../convex/_generated/api";

// Live loop: real Slack session + real Mastra agent + local Convex. DENY by default.
// usage: tsx scripts/06-live-run.ts "<prompt>" [denied|approved]
// 'approved' is refused unless AGENT_RECEIPT_ALLOW_APPROVE=yes is set in the environment (the owner's go-ahead).
const prompt = process.argv[2];
const decision = (process.argv[3] ?? "denied") as "denied" | "approved";
if (decision === "approved" && process.env.AGENT_RECEIPT_ALLOW_APPROVE !== "yes") { console.log("REFUSED: approve needs AGENT_RECEIPT_ALLOW_APPROVE=yes"); process.exit(2); }
const CHANNEL = process.env.TEST_CHANNEL_ID;
if (!CHANNEL) { console.log("Set TEST_CHANNEL_ID to your test channel id (see scripts/05-live-check.ts)"); process.exit(2); }
const USER = process.env.COMPOSIO_USER_ID ?? "demo-user";

const envLocal = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const url = /^CONVEX_URL=(.*)$/m.exec(envLocal)![1].trim();
const adminKey = JSON.parse(readFileSync(new URL("../.convex/local/default/config.json", import.meta.url), "utf8")).adminKey as string;
const common = { composioUserId: process.env.COMPOSIO_USER_ID ?? "demo-user", openaiKey: process.env.OPENAI_API_KEY!, composioKey: process.env.COMPOSIO_API_KEY!, adminKey, deploymentUrl: url };
const client = new ConvexHttpClient(url);

// Slack history count via a separate read-only session, before and after.
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY });
const rs: any = await composio.create(USER, { sessionPreset: "direct_tools", toolkits: { enable: ["slack"] }, tools: { slack: { enable: ["SLACK_FETCH_CONVERSATION_HISTORY"] } } } as any);
const count = async () => { const h: any = await rs.execute("SLACK_FETCH_CONVERSATION_HISTORY", { channel: CHANNEL, limit: 50 }); return (h.data?.messages ?? []).length; };
const before = await count();
console.log("channel messages before:", before);

const runId = await client.mutation(api.runs.create, { prompt });
let out: any = await client.action(api.agent.liveStart, { runId, prompt, ...common });
console.log("start ->", out.finishReason, "| tool calls:", JSON.stringify(out.toolCalls), "| composioSessionId present:", !!out.composioSessionId);
let round = 0;
while (out.finishReason === "suspended" && round < 3) {
  const ap = (await client.query(api.runs.listApprovals, { runId })).find((x) => x.status === "pending")!;
  console.log("\nAPPROVAL CARD (public fields only):", Object.keys(ap).join(","));
  console.log("  tool:", ap.toolSlug);
  console.log("  card message:", ap.humanMessage.replace(/\n/g, " ").slice(0, 900));
  console.log("  public output contains requestState?", JSON.stringify(ap).includes("requestState"));
  await client.mutation(api.runs.decide, { approvalId: ap._id, decision });
  console.log("decided:", decision);
  out = await client.action(api.agent.liveResume, { runId, approvalId: ap._id, mastraRunId: out.runId, toolCallId: ap.toolCallId, composioSessionId: out.composioSessionId, ...common });
  round++;
}
console.log("\nFINAL finishReason:", out.finishReason, "| agent said:", String(out.text).slice(0, 400));
console.log("tool results:", JSON.stringify(out.toolResults).slice(0, 600));
for (const e of await client.query(api.runs.listEvents, { runId })) console.log(String(e.seq).padStart(2), e.kind.padEnd(18), (e.status ?? "").padEnd(10), e.summary.slice(0, 120));
const after = await count();
console.log("channel messages after:", after, "=> nothing posted:", before === after);

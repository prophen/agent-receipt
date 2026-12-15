import { ConvexHttpClient } from "convex/browser";
import { readFileSync } from "node:fs";
import { api } from "../convex/_generated/api";

// usage: tsx scripts/02-run.ts "<prompt>" <decision1,decision2,...>   (decision: approved|denied|always_approved)
const prompt = process.argv[2];
const decisions = (process.argv[3] ?? "approved").split(",");
const envLocal = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const url = /^CONVEX_URL=(.*)$/m.exec(envLocal)![1].trim();
const adminKey = JSON.parse(readFileSync(new URL("../.convex/local/default/config.json", import.meta.url), "utf8")).adminKey as string;
const common = { openaiKey: process.env.OPENAI_API_KEY!, adminKey, deploymentUrl: url };
const client = new ConvexHttpClient(url);

const runId = await client.mutation(api.runs.create, { prompt });
let out: any = await client.action(api.agent.start, { runId, prompt, ...common });
let round = 0;
while (out.finishReason === "suspended" && round < 6) {
  const brief = { finishReason: out.finishReason, mastraRunId: out.runId, keys: out.suspendPayloadKeys, toolCalls: out.toolCalls };
  console.log("PAUSED:", JSON.stringify(brief), "suspendPayload:", JSON.stringify(out.suspendPayload).slice(0, 400));
  const pending = (await client.query(api.runs.listApprovals, { runId })).filter((x) => x.status === "pending");
  console.log("pending approvals via PUBLIC query:", pending.length, "fields:", Object.keys(pending[0] ?? {}).join(","));
  console.log("public approval leaks requestState?", JSON.stringify(pending).includes("rs_"));
  const ap = pending[0];
  const d = (decisions[round] ?? "approved") as any;
  await client.mutation(api.runs.decide, { approvalId: ap._id, decision: d });
  console.log("decided:", d, "for", ap.toolSlug, ap.argsPreview.slice(0, 120));
  out = await client.action(api.agent.resume, { runId, approvalId: ap._id, mastraRunId: out.runId, toolCallId: ap.toolCallId, ...common });
  round++;
}
console.log("FINAL:", JSON.stringify({ finishReason: out.finishReason, text: out.text, toolResults: out.toolResults, usage: out.usage }));
const events = await client.query(api.runs.listEvents, { runId });
for (const e of events) console.log(String(e.seq).padStart(2), e.kind.padEnd(18), (e.status ?? "").padEnd(10), e.summary.slice(0, 700));
console.log("run:", JSON.stringify(await client.query(api.runs.getRun, { runId })).slice(0, 300));

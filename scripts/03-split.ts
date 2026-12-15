import { ConvexHttpClient } from "convex/browser";
import { readFileSync, writeFileSync } from "node:fs";
import { api } from "../convex/_generated/api";
const mode = process.argv[2]; // start | resume
const envLocal = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const url = /^CONVEX_URL=(.*)$/m.exec(envLocal)![1].trim();
const adminKey = JSON.parse(readFileSync(new URL("../.convex/local/default/config.json", import.meta.url), "utf8")).adminKey as string;
const common = { openaiKey: process.env.OPENAI_API_KEY!, adminKey, deploymentUrl: url };
const client = new ConvexHttpClient(url);
const STATE = "/tmp/spike-state.json";
if (mode === "start") {
  const prompt = "Read the history of channel C_TEST_CHANNEL, then post exactly one short reply. No other messages.";
  const runId = await client.mutation(api.runs.create, { prompt });
  const out: any = await client.action(api.agent.start, { runId, prompt, ...common });
  const ap = (await client.query(api.runs.listApprovals, { runId })).find((x) => x.status === "pending")!;
  writeFileSync(STATE, JSON.stringify({ runId, mastraRunId: out.runId, approvalId: ap._id, toolCallId: ap.toolCallId }));
  console.log("started:", out.finishReason, "approval pending:", ap.status);
} else {
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  await client.mutation(api.runs.decide, { approvalId: s.approvalId, decision: "approved" });
  const out: any = await client.action(api.agent.resume, { runId: s.runId, approvalId: s.approvalId, mastraRunId: s.mastraRunId, toolCallId: s.toolCallId, ...common });
  console.log("resumed after backend restart:", out.finishReason, "|", out.text);
  for (const e of await client.query(api.runs.listEvents, { runId: s.runId })) console.log(e.seq, e.kind, e.status ?? "", e.summary.slice(0, 100));
}

import { Composio, ComposioToolInputRequiredError } from "@composio/core";
import { MastraProvider } from "@composio/mastra";
import { trim } from "../lib/agentLib";

// Live checks against the throwaway Slack workspace. NEVER posts: the gate probe uses a non-existent channel id,
// and deny never runs the tool. Reads COMPOSIO_API_KEY from env; never prints it.
const USER = process.env.COMPOSIO_USER_ID ?? "demo-user";
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY, provider: new MastraProvider() });
const short = (x: unknown, n = 700) => JSON.stringify(x, (k, v) => (k === "requestState" ? "[hidden]" : v))?.slice(0, n);
const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;

const session: any = await composio.create(USER, {
  sessionPreset: "direct_tools",
  toolkits: { enable: ["slack"] },
  tools: { slack: { enable: ["SLACK_FIND_CHANNELS", "SLACK_FETCH_CONVERSATION_HISTORY", "SLACK_SEND_MESSAGE"], requireApproval: ["SLACK_SEND_MESSAGE"] } },
} as any);

// 1. connection status
const tk = await session.toolkits();
const sl = (tk.items ?? []).find((t: any) => t.slug === "slack");
console.log("1. slack connection:", short(sl?.connection, 400));

const found: any = await session.execute("SLACK_FIND_CHANNELS", { query: "test-channel", types: "public_channel,private_channel" });
console.log("   FIND_CHANNELS resultType:", found.resultType, "raw bytes:", bytes(found));
const chans = found.data?.channels ?? found.data?.data?.channels ?? [];
console.log("   data keys:", Object.keys(found.data ?? {}).join(","), "| channels found:", chans.length, chans.map((c: any) => ({ id: c.id, name: c.name, is_member: c.is_member, is_private: c.is_private })));
const ch = chans.find((c: any) => c.name === "test-channel") ?? chans[0];
if (!ch) { console.log("NO CHANNEL FOUND. error:", short(found.error ?? found.data, 500)); process.exit(0); }
console.log("CHANNEL_ID=" + ch.id);

const hist = async () => (await session.execute("SLACK_FETCH_CONVERSATION_HISTORY", { channel: ch.id, limit: 50 })) as any;
const h1 = await hist();
const msgs = h1.data?.messages ?? h1.data?.data?.messages ?? [];
console.log("   HISTORY resultType:", h1.resultType, "| messages:", msgs.length, "| raw bytes:", bytes(h1), "| trimmed bytes:", bytes(trim(h1.data)));
console.log("   message fields:", Object.keys(msgs[0] ?? {}).join(","));
console.log("   longest raw string chars:", Math.max(0, ...msgs.map((m: any) => (m.text ?? "").length)));
console.log("   x5.8 snapshot estimate of trimmed:", Math.round(bytes(trim(h1.data)) * 5.8), "bytes vs 1048576 limit");
for (const m of msgs.slice().reverse()) console.log("   -", String(m.text ?? "").replace(/\n/g, " ").slice(0, 110));
const before = msgs.length;

// 2. gated send, SAFE probe: nonexistent channel, so if the gate failed open it would just error, never post
const args = { channel: "C0000000000", markdown_text: "[Agent Receipt test] gate probe, must never post" };
let err: any;
try { const r = await session.execute("SLACK_SEND_MESSAGE", args); console.log("2. UNEXPECTED: no approval error. returned:", short(r)); }
catch (e: any) { err = e; }
if (err) {
  console.log("2. threw:", err?.constructor?.name, "| instanceof ComposioToolInputRequiredError:", err instanceof ComposioToolInputRequiredError, "| message:", String(err.message).slice(0, 200));
  if (err instanceof ComposioToolInputRequiredError) {
    console.log("   inputRequests:", JSON.stringify(err.inputRequests, null, 1).slice(0, 1800));
    const rs = err.requestState ?? "";
    console.log("   requestState: type", typeof err.requestState, "| length", rs.length, "| charset:", /^[A-Za-z0-9_\-=.]+$/.test(rs) ? "url-safe/base64-like" : "other", "| non-enumerable:", !Object.keys(err).includes("requestState"));
    // 3. deny
    const qid = Object.keys(err.inputRequests)[0];
    for (const [label, resp] of [["accept+deny", { action: "accept", content: { decision: "deny" } }], ["decline", { action: "decline" }]] as const) {
      try {
        const d: any = await session.execute("SLACK_SEND_MESSAGE", args, { inputResponses: { [qid]: resp as any }, requestState: err.requestState });
        console.log("3. deny via", label, "->", short({ resultType: d.resultType, error: d.error, data: d.data }, 400));
      } catch (e: any) { console.log("3. deny via", label, "threw:", e?.constructor?.name, String(e.message).slice(0, 200)); }
      // fresh gate each time (state is single-use per call): re-trigger
      if (label === "accept+deny") { try { await session.execute("SLACK_SEND_MESSAGE", args); } catch (e2: any) { err = e2; } }
    }
  }
}
const h2 = await hist();
const after = (h2.data?.messages ?? h2.data?.data?.messages ?? []).length;
console.log("3. history count before:", before, "after:", after, "=> nothing posted:", before === after);

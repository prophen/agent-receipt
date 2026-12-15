import { Composio } from "@composio/core";
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY });
const rs: any = await composio.create(process.env.COMPOSIO_USER_ID ?? "demo-user", { sessionPreset: "direct_tools", toolkits: { enable: ["slack"] }, tools: { slack: { enable: ["SLACK_FETCH_CONVERSATION_HISTORY"] } } } as any);
const h: any = await rs.execute("SLACK_FETCH_CONVERSATION_HISTORY", { channel: process.env.TEST_CHANNEL_ID, limit: 50 });
const m = h.data?.messages ?? [];
console.log("count:", m.length);
for (const x of m.slice(0, 3)) console.log(x.ts, x.user ?? x.bot_id ?? "-", String(x.text).slice(0, 140).replace(/\n/g," "));
console.log("matching test messages:", m.filter((x: any) => String(x.text).includes("[Agent Receipt test]")).length);

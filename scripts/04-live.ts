import { Composio, ComposioToolInputRequiredError } from "@composio/core";
import { MastraProvider } from "@composio/mastra";

// Live Composio check for the Slack test workspace. Reads COMPOSIO_API_KEY from the process env; never prints it.
// Safe by design: only executes a send when Slack is NOT connected (to observe the pre-connection error).
const USER = process.env.COMPOSIO_USER_ID ?? "demo-user";
const TOOLKIT = "slack";
const READ_CHANNELS = "SLACK_FIND_CHANNELS";
const READ_HISTORY = "SLACK_FETCH_CONVERSATION_HISTORY";
const SEND = "SLACK_SEND_MESSAGE"; // Also send paths: SLACK_CHAT_POST_MESSAGE (deprecated), SLACK_SCHEDULE_MESSAGE, SLACK_SEND_EPHEMERAL_MESSAGE. Keep out of the tool list or gate too.

const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY, provider: new MastraProvider() });
const short = (x: unknown, n = 500) => JSON.stringify(x, (k, v) => (k === "requestState" ? "[hidden]" : v))?.slice(0, n);

// Extra probe: does a v3-only long-form slug get rejected by a direct_tools session (sessions only accept slugs from the tool-router catalog)?
try {
  await composio.create(USER, { sessionPreset: "direct_tools", toolkits: { enable: [TOOLKIT] }, tools: { [TOOLKIT]: { enable: ["SLACK_ARCHIVE_A_SLACK_CONVERSATION"] } } } as any);
  console.log("probe: v3-only slug SLACK_ARCHIVE_A_SLACK_CONVERSATION was ACCEPTED");
} catch (e: any) { console.log("probe: v3-only slug rejected:", String(e?.details?.message ?? e?.message ?? e).slice(0, 160)); }

const session: any = await composio.create(USER, {
  sessionPreset: "direct_tools",
  toolkits: { enable: [TOOLKIT] },
  // Gate the send by explicit slug (hint tags alone are not reliable for send tools).
  tools: { [TOOLKIT]: { enable: [READ_CHANNELS, READ_HISTORY, SEND], requireApproval: [SEND] } },
} as any);
console.log("session created; id length:", String(session.sessionId).length);

const tools = await session.tools();
console.log("session.tools() keys:", Object.keys(tools));
for (const [slug, t] of Object.entries<any>(tools)) {
  const props = t?.inputSchema?.["~standard"]?.jsonSchema?.input?.()?.properties ?? {};
  console.log(" ", slug, "inputs:", Object.keys(props).join(","));
}

const tk = await session.toolkits();
const sl = (tk.items ?? []).find((t: any) => t.slug === TOOLKIT);
console.log("slack toolkit entry:", short(sl, 400));
const connected = !!sl?.connection?.connectedAccount?.id || sl?.connection?.isActive === true;
console.log("slack connected for user:", connected);

if (!connected) {
  const req = await session.authorize(TOOLKIT);
  console.log("CONNECT_LINK=" + (req.redirectUrl ?? (req as any).redirect_url));
  console.log("connection request status:", req.status ?? "");
  try {
    const r = await session.execute(SEND, { channel: "C0000000000", markdown_text: "approval check, not sent" });
    console.log("execute returned:", short(r));
  } catch (e: any) {
    console.log("execute threw:", e?.constructor?.name, "| isInputRequired:", e instanceof ComposioToolInputRequiredError);
    if (e instanceof ComposioToolInputRequiredError) { console.log("inputRequests:", short(e.inputRequests, 900)); console.log("has requestState:", !!e.requestState); }
    else console.log("message:", String(e?.message ?? e).slice(0, 500), "| status:", e?.status ?? e?.statusCode);
  }
} else {
  console.log("Slack is connected. Not executing anything from this script. Next step is the approval check.");
}

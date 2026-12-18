"use node";
import { Composio } from "@composio/core";
import { internalAction } from "./_generated/server";

export const read = internalAction({
  args: {},
  handler: async () => {
    const { SANDBOX_USER_ID, SANDBOX_CHANNEL_ID, COMPOSIO_API_KEY } = process.env;
    if (!SANDBOX_USER_ID || !SANDBOX_CHANNEL_ID || !COMPOSIO_API_KEY) return "Sandbox connection is not configured.";
    const slug = "SLACK_FETCH_CONVERSATION_HISTORY";
    try {
      const client = new Composio({ apiKey: COMPOSIO_API_KEY });
      const session = await client.create(SANDBOX_USER_ID, {
        sessionPreset: "direct_tools", toolkits: { enable: ["slack"] }, tools: { slack: { enable: [slug] } },
      });
      const result = await session.execute(slug, { channel: SANDBOX_CHANNEL_ID, limit: 10 });
      const data = result.data as { messages?: unknown; data?: { messages?: unknown } };
      const messages = data?.messages ?? data?.data?.messages;
      if (result.resultType === "completed" && Array.isArray(messages)) {
        return `Read ${messages.length} recent sandbox message${messages.length === 1 ? "" : "s"}. Nothing was sent.`;
      }
    } catch { /* Do not return provider errors or workspace details. */ }
    return "The sandbox channel could not be read. Try the replay instead.";
  },
});

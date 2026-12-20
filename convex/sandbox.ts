"use node";
import { Composio } from "@composio/core";
import { internalActionGeneric } from "convex/server";

export const read = internalActionGeneric({
  args: {},
  handler: async () => {
    const { SANDBOX_USER_ID, SANDBOX_CHANNEL_ID, COMPOSIO_API_KEY } = process.env;
    if (!SANDBOX_USER_ID || !SANDBOX_CHANNEL_ID || !COMPOSIO_API_KEY) return null;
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
        return Math.min(messages.length, 10);
      }
    } catch { /* Do not return provider errors or workspace details. */ }
    return null;
  },
});

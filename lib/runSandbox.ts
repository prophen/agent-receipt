import { anyApi, type GenericActionCtx } from "convex/server";

export type SandboxResult = { kind: "live"; count: number } | { kind: "limited" | "offline" | "unavailable" };
type Context = Pick<GenericActionCtx<any>, "runMutation" | "runAction">;

// Shared between the local action and the isolated public HTTP route.
// No prompts, drafts, decisions, channel names or Slack messages cross this API.
export async function runSandbox(ctx: Context, visitor: string): Promise<SandboxResult> {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(visitor)) {
    return { kind: "unavailable" };
  }
  if (process.env.RECEIPT_SANDBOX !== "yes" || !process.env.SANDBOX_USER_ID ||
      !process.env.SANDBOX_CHANNEL_ID || !process.env.COMPOSIO_API_KEY) return { kind: "offline" };
  try {
    if (!await ctx.runMutation(anyApi.sandboxLimits.reserve, { visitor })) return { kind: "limited" };
    const count = await ctx.runAction(anyApi.sandbox.read, {});
    if (Number.isInteger(count) && count >= 0 && count <= 10) return { kind: "live", count };
  } catch { /* Only return a fixed error code, never provider data. */ }
  return { kind: "unavailable" };
}

import { action, query } from "./_generated/server";
import { v } from "convex/values";
import { recording } from "../lib/recording";
import { runSandbox } from "../lib/runSandbox";

export const get = query({ args: {}, handler: () => recording });

export const trySandbox = action({
  args: { visitor: v.string() },
  handler: (ctx, { visitor }) => runSandbox(ctx, visitor),
});

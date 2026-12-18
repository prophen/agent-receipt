import { mastraStorage } from "@mastra/convex/server";
import { internalMutation } from "../_generated/server";

// The SDK registers a public mutation. Only the server-side ConvexStore client
// with admin auth should be able to inspect or change suspended runs.
export const handle = internalMutation(Reflect.get(mastraStorage, "_handler"));

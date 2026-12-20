import { httpActionGeneric } from "convex/server";
import { runSandbox } from "../lib/runSandbox";

export const sandboxRoute = httpActionGeneric(async (ctx, req) => {
  // The custom header forces a preflight for cross-site browser requests.
  // No CORS headers. The shared global limit also applies outside browsers.
  const visitor = req.headers.get("X-Sandbox-Visitor");
  if (req.headers.get("Origin") !== process.env.CONVEX_SITE_URL || !visitor ||
      new URL(req.url).search || req.body !== null && (req.headers.get("content-length") !== "0")) {
    return new Response(null, { status: 403 });
  }
  const result = await runSandbox(ctx, visitor);
  return Response.json(result, {
    status: result.kind === "limited" ? 429 : result.kind === "live" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
});

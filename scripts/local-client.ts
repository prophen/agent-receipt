import { readFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

// CLI scripts run on the same machine as the anonymous backend. Never send
// admin credentials to a URL selected by a browser or environment override.
const local = JSON.parse(readFileSync(new URL("../.convex/local/default/config.json", import.meta.url), "utf8"));
if (!Number.isInteger(local.ports.cloud) || !local.adminKey) throw new Error("Start local Convex first.");
export const owner = readFileSync(new URL("../.convex/owner", import.meta.url), "utf8").trim();
export const client = new ConvexHttpClient("http://127.0.0.1:" + local.ports.cloud);
(client as ConvexHttpClient & { setAdminAuth(key: string): void }).setAdminAuth(local.adminKey);
export const admin = anyApi;

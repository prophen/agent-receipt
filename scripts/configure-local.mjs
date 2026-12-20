import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";

const local = parseEnv(readFileSync(".env.local", "utf8"));
const config = JSON.parse(readFileSync(".convex/local/default/config.json", "utf8"));
if (!local.CONVEX_DEPLOYMENT?.startsWith("anonymous:") ||
    local.VITE_CONVEX_URL !== "http://127.0.0.1:" + config.ports.cloud) {
  throw new Error("Start anonymous local Convex first.");
}
const ownerFile = ".convex/owner";
if (!existsSync(ownerFile)) {
  writeFileSync(ownerFile, randomBytes(24).toString("base64url"), { mode: 0o600, flag: "wx" });
}
const settings = { ...process.env, RECEIPT_OWNER: readFileSync(ownerFile, "utf8").trim(), RECEIPT_ADMIN_KEY: config.adminKey };
const names = ["SANDBOX_USER_ID", "SANDBOX_CHANNEL_ID", "RECEIPT_SANDBOX", "RECEIPT_OWNER", "COMPOSIO_USER_ID", "TEST_CHANNEL_ID", "RECEIPT_ADMIN_KEY", "COMPOSIO_API_KEY", "OPENAI_API_KEY"];
const values = names.filter(name => settings[name]).map(name => name + "=" + JSON.stringify(settings[name]));
const result = spawnSync("convex", ["env", "set", "--force"], {
  input: values.join("\n") + "\n",
  env: { PATH: process.env.PATH, HOME: process.env.HOME, CONVEX_AGENT_MODE: "anonymous", CONVEX_DEPLOYMENT: local.CONVEX_DEPLOYMENT },
  stdio: ["pipe", "ignore", "ignore"],
});
if (result.status !== 0) throw new Error("Could not configure anonymous Convex. Check npm run backend.");
console.log("Updated local Convex settings:", names.filter(name => settings[name]).join(", "));

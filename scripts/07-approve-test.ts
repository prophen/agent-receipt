// Posts exactly one clearly labelled test message to your test channel, through the gated path, with APPROVE.
// Run: npx tsx scripts/07-approve-test.ts   (this REALLY posts one message, as the connected Slack user)
// Needs local Convex running (CONVEX_AGENT_MODE=anonymous npx convex dev --typecheck disable --tail-logs always).
import { spawnSync } from "node:child_process";
if (!process.env.TEST_CHANNEL_ID) { console.log("Set TEST_CHANNEL_ID first"); process.exit(2); }
const MSG = "[Agent Receipt test] This is a one-off test message from my approval-inbox hackathon project. Nothing to do here.";
const prompt = "Post exactly one message in Slack channel " + process.env.TEST_CHANNEL_ID + " with SLACK_SEND_MESSAGE, using exactly this text and nothing else: " + MSG + " Do not read history first and do not post anything else.";
const r = spawnSync("npx", ["tsx", "scripts/06-live-run.ts", prompt, "approved"], { stdio: "inherit", env: { ...process.env, AGENT_RECEIPT_ALLOW_APPROVE: "yes", AGENT_RECEIPT_TEST_MESSAGE: MSG } });
process.exit(r.status ?? 1);

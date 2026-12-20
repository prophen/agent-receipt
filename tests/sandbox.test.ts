import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { sandboxRun, type Choice } from "../lib/sandboxRun";
import { runSandbox } from "../lib/runSandbox";
import { sandboxRoute } from "../release/sandboxRoute";

const live = { kind: "live", count: 10 } as const;
const sign: Choice = { decision: "approved", at: 2400 };
const refuse: Choice = { decision: "denied", at: 4600 };

test("sandbox choices affect the sample channel and event receipt together", () => {
  const pending = sandboxRun(live, 800, []);
  assert.equal(pending.status, "waiting_approval");
  assert.equal(pending.receipt, undefined);
  const run = sandboxRun(live, 800, [sign, refuse]);
  assert.equal(run.status, "completed");
  assert.deepEqual(run.counts, { did: 2, blocked: 1, failed: 0 });
  assert.deepEqual(run.receipt?.did, ["Read 10 messages", "Simulated send"]);
  assert.equal(run.replies.length, 1);
  assert.doesNotMatch(run.replies[0], /Friday/);
  const allowed = sandboxRun(live, 800, [{ ...sign, decision: "always_approved" }]);
  assert.equal(allowed.replies.length, 2);
  assert.equal(allowed.events.filter(e => e.kind === "approval_requested").length, 1);
  assert.equal(sandboxRun(live, 800, []).replies.length, 0);
});

test("fallback distinguishes a simulated read from a real empty channel", () => {
  for (const kind of ["offline", "unavailable", "limited"] as const) {
    const run = sandboxRun({ kind }, 100, [refuse, refuse]);
    assert.deepEqual(run.receipt?.did, ["Simulated read"]);
    assert.equal(run.replies.length, 0);
    assert.equal(run.counts.blocked, 2);
  }
  assert.deepEqual(sandboxRun({ kind: "live", count: 0 }, 10, [refuse, refuse]).receipt?.did, ["Read 0 messages"]);
});

test("count endpoint rejects cross-origin requests, denies over quota and never returns raw data", async t => {
  const site = "https://example.test";
  const env = { CONVEX_SITE_URL: site, RECEIPT_SANDBOX: "yes", SANDBOX_USER_ID: "sample", SANDBOX_CHANNEL_ID: "sample", COMPOSIO_API_KEY: "sample" };
  const original = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => { process.env = original; });
  let allowed = false;
  let calls = 0;
  let response: unknown = { messages: ["private"] };
  const ctx = {
    runMutation: async () => allowed,
    runAction: async () => { calls++; return response; },
  } as unknown as Parameters<typeof runSandbox>[0];
  const visitor = randomUUID();
  const handler = Reflect.get(sandboxRoute, "_handler");
  const request = (origin: string, path = "/sandbox") => handler(ctx, new Request(site + path, {
    method: "POST", headers: { Origin: origin, "X-Sandbox-Visitor": visitor },
  }));
  assert.equal((await request("https://other.test")).status, 403);
  assert.equal((await request(site, "/sandbox?channel=other")).status, 403);
  assert.equal((await request(site)).status, 429);
  assert.equal(calls, 0);
  allowed = true;
  assert.deepEqual(await runSandbox(ctx, "invalid"), { kind: "unavailable" });
  assert.equal(calls, 0);
  assert.deepEqual(await (await request(site)).json(), { kind: "unavailable" });
  response = 11;
  assert.deepEqual(await runSandbox(ctx, visitor), { kind: "unavailable" });
  response = 7;
  assert.deepEqual(await (await request(site)).json(), { kind: "live", count: 7 });
});

test("only the signed draft changes and refused edits are discarded", () => {
  const editedText = "Sam, thanks!\nI’ll check again tomorrow.";
  const run = sandboxRun(live, 100, [{ ...sign, editedText }, { ...refuse, editedText: "Discard me" }]);
  assert.deepEqual(run.replies, [editedText]);
  assert.deepEqual(run.events.filter(e => e.kind === "approval_decided").map(e => e.argsPreview), [editedText, undefined]);
  const auto = sandboxRun(live, 100, [{ ...sign, decision: "always_approved", editedText }]);
  assert.equal(auto.replies[0], editedText);
  assert.match(auto.replies[1], /^Jo,/);
  assert.throws(() => sandboxRun(live, 100, [{ ...sign, editedText: "  " }]));
});

import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { admin, client, owner } from "./local-client";

// Exercise the public boundary with no admin header, then rehearse with a
// normal owner session. No agent, storage writes to Slack, or model calls.
const visitor = new ConvexHttpClient(client.url, { logger: false });
const invalid = "invalid";
assert.equal(await visitor.query(api.runs.setup, { owner: invalid }), "Invalid passphrase");
await assert.rejects(visitor.query(api.runs.latest, { owner: invalid }), /Invalid passphrase/);
await assert.rejects(visitor.mutation(api.runs.submit, { owner: invalid, mode: "rehearsal", prompt: "test" }), /Invalid passphrase/);
await assert.rejects(visitor.mutation(admin.mastra.storage.handle, {}), /public function|not found|internal/i);
const replay = await visitor.query(api.replay.get);
assert.equal(replay.receipt.blocked.length, 1);
const id = randomUUID();
for (const expected of [true, true, false]) {
  assert.equal(await client.mutation(admin.sandboxLimits.reserve, { visitor: id }), expected);
}
const current = await visitor.query(api.runs.latest, { owner });
if (current && !current.demo && ["running", "queued", "waiting_approval"].includes(current.status)) {
  throw new Error("Finish the current task before starting the rehearsal.");
}
const runId = await visitor.mutation(api.runs.submit, { owner, mode: "rehearsal", prompt: "Rehearse the three launch replies." });
const args = { owner, runId };
async function waitFor<T>(read: () => Promise<T>) {
  for (let i = 0; i < 60; i++) {
    const result = await read();
    if (result) return result;
    await delay(250);
  }
  throw new Error("Timed out waiting for the rehearsal.");
}
let firstDraft = "";
const edit = "I’ll check the build again on Monday.";
for (const decision of ["approved", "approved", "denied"] as const) {
  const card = await waitFor(async () => (await visitor.query(api.runs.listApprovals, args)).find(a => a.status === "pending"));
  assert.ok(card.message && card.channel === "#launch" && !("fullArgs" in card));
  const response = { owner, approvalId: card._id, decision, editedText: firstDraft ? undefined : edit };
  if (!firstDraft) {
    firstDraft = card.message;
    for (const editedText of ["  ", "x".repeat(3001)]) {
      await assert.rejects(visitor.mutation(api.runs.decide, { ...response, editedText }), /Invalid draft edit/);
    }
  }
  if (decision === "denied") {
    await assert.rejects(visitor.mutation(api.runs.decide, { ...response, editedText: edit }), /Invalid draft edit/);
  }
  await assert.rejects(visitor.mutation(api.runs.decide, { ...response, owner: invalid }), /Invalid passphrase/);
  const results = await Promise.allSettled([visitor.mutation(api.runs.decide, response), visitor.mutation(api.runs.decide, response)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
}
const receipt = await waitFor(() => visitor.query(api.receipts.get, args));
const cards = await visitor.query(api.runs.listApprovals, args);
assert.equal(cards[0].message, firstDraft);
assert.equal(cards[0].editedText, edit);
const events = await visitor.query(api.runs.listEvents, args);
assert.deepEqual(events.filter(e => e.kind === "approval_decided").map(e => e.argsPreview), [edit, undefined, undefined]);
assert.deepEqual(receipt.counts, { did: 3, blocked: 1, failed: 0 });
await assert.rejects(visitor.query(api.receipts.get, { ...args, owner: invalid }), /Invalid passphrase/);
console.log("Owner checks, storage isolation, sandbox limits, duplicate decisions and rehearsal receipt passed.");

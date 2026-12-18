import test from "node:test";
import assert from "node:assert/strict";
import { receiptFacts } from "../lib/receiptFacts";

const send = (kind: string, status: string) => ({
  kind, status, toolSlug: "SLACK_SEND_MESSAGE", summary: "Private draft text",
});
const denied = send("approval_decided", "denied");

test("no success until the tool confirms it", () => {
  const events = [
    send("tool_call", "running"), send("approval_requested", "pending"),
    send("approval_decided", "approved"),
  ];
  assert.deepEqual(receiptFacts(events).counts, { did: 0, blocked: 0, failed: 0 });
  assert.equal(receiptFacts([...events, send("tool_result", "completed")]).did.length, 1);
});

test("one block per denial, including Composio's failed result and explicit denied results", () => {
  for (const status of ["failed", "denied", "blocked"]) {
    const result = receiptFacts([denied, send("tool_result", status)]);
    assert.deepEqual(result.counts, { did: 0, blocked: 1, failed: 0 });
  }
  assert.equal(receiptFacts([denied]).blocked.length, 1);
  assert.equal(receiptFacts([send("tool_result", "denied")]).blocked.length, 1);
});

test("a later retry can fail independently, and always-allowed sends each need a result", () => {
  const receipt = receiptFacts([
    denied, send("tool_call", "running"), send("tool_result", "failed"),
    send("approval_decided", "always_approved"), send("tool_result", "completed"),
    send("tool_call", "running"), send("tool_result", "completed"),
  ]);
  assert.deepEqual(receipt.counts, { did: 2, blocked: 1, failed: 1 });
  assert.equal(receipt.headline, "2 completed · 1 blocked · 1 failed");
  assert.ok(!JSON.stringify(receipt).includes("Private draft text"));
});

test("count a read as one action and keep errors and private data out of summary inputs", () => {
  const read = {
    kind: "tool_result", status: "completed", toolSlug: "SLACK_FETCH_CONVERSATION_HISTORY",
    summary: "Read 10 messages", argsPreview: "Private history",
  };
  const receipt = receiptFacts([read, { kind: "error", summary: "Private provider details" }]);
  assert.deepEqual(receipt.did, ["Read 10 messages"]);
  assert.deepEqual(receipt.failed, ["Agent run"]);
  assert.equal(receipt.summaryText, "The agent read 10 messages. One failure was recorded.");
  assert.ok(!JSON.stringify(receipt).includes("Private"));
  assert.deepEqual(receiptFacts([{ ...read, summary: "Read 10 messages. Private" }]).did, ["Read Slack channel history"]);
});

test("rehearsal sends and reads never claim a real Slack action", () => {
  const read = {
    kind: "tool_result", status: "completed", toolSlug: "SLACK_FETCH_CONVERSATION_HISTORY",
    summary: "Simulated read",
  };
  const preview = receiptFacts([read, { ...send("tool_result", "completed"), summary: "Simulated send" }]);
  assert.deepEqual(preview.did, ["Simulated read", "Simulated send"]);
  assert.match(preview.summaryText, /no changes in Slack/);
  const receipt = receiptFacts([send("tool_result", "completed"), denied], true);
  assert.deepEqual(receipt.did, ["Simulated send"]);
  assert.deepEqual(receipt.blocked, ["Simulated send"]);
  assert.match(receipt.summaryText, /no changes in Slack/);
});

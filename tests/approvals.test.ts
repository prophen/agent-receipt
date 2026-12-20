import assert from "node:assert/strict";
import test from "node:test";
import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";
import { ConvexStore } from "@mastra/convex";
import { readFileSync } from "node:fs";
import { InMemoryStore } from "@mastra/core/storage";
import { MastraLanguageModelV2Mock } from "@mastra/core/test-utils/llm-mock";
import { DENIED_TEXT, type Hooks, mockSession, SEND, slackTools } from "../lib/agentLib";

const channel = "C_TEST";
const first = "The checkout build is on staging. ".repeat(15);
const second = "I can check the mobile layout.";
const third = "The review is Thursday.";

function fixture(editedText?: string) {
  const cards: Parameters<Hooks["createApproval"]>[0][] = [];
  const events: Parameters<Hooks["log"]>[0][] = [];
  const calls: Parameters<typeof mockSession.execute>[] = [];
  const session = {
    execute: async (...args: Parameters<typeof mockSession.execute>) => {
      calls.push(args);
      return mockSession.execute(...args);
    },
  } as unknown as Parameters<typeof slackTools>[0];
  let status = "pending";
  const hooks: Hooks = {
    log: async event => { events.push(event); },
    createApproval: async card => String(cards.push(card)),
    loadApproval: async id => ({ status, editedText, questionIds: [], fullArgs: cards[Number(id) - 1].fullArgs }),
  };
  return {
    cards, events, calls,
    tools: (approvalId?: string, deniedPreviews: string[] = []) =>
      slackTools(session, hooks, channel, approvalId ? { approvalId, deniedPreviews } : undefined).tools,
    decide: (value: string) => { status = value; },
  };
}

test("Mastra suspends, denies without a send, then allows remaining messages in this run only", async () => {
  const f = fixture();
  const config = process.env.CHECK_LOCAL_STORAGE === "yes"
    ? JSON.parse(readFileSync(".convex/local/default/config.json", "utf8")) : null;
  const storage = config ? new ConvexStore({
    id: "local-test", deploymentUrl: "http://127.0.0.1:" + config.ports.cloud,
    adminAuthToken: config.adminKey,
  }) : new InMemoryStore();
  const usage = { inputTokens: 1, outputTokens: 2, totalTokens: 3 };
  const drafts = [first, second, third].map((markdown_text, index) => ({
    content: [{ type: "tool-call" as const, toolCallId: "draft-" + index, toolName: SEND, input: JSON.stringify({ markdown_text }) }],
    finishReason: "tool-calls" as const, usage, warnings: [],
  }));
  const model = new MastraLanguageModelV2Mock({ doGenerate: [
    ...drafts, { content: [{ type: "text", text: "Done" }], finishReason: "stop", usage, warnings: [] },
  ] });
  function agent(approvalId?: string) {
    const tools = f.tools(approvalId, f.cards.slice(0, 1).map(card => card.argsPreview));
    const agent = new Agent({ id: "receipt-agent", name: "receipt-agent", model, instructions: "Test", tools });
    return new Mastra({ agents: { agent }, storage, logger: false }).getAgent("agent");
  }
  const start = await agent().generate("Reply", { maxSteps: 6 });
  assert.equal(start.finishReason, "suspended");
  assert.deepEqual(JSON.parse(f.cards[0].argsPreview), { channel, markdown_text: first });
  assert.equal(f.calls.length, 0);

  f.decide("denied");
  const next = await agent("1").resumeGenerate({ approvalId: "1" }, {
    runId: start.runId, toolCallId: f.cards[0].toolCallId, maxSteps: 6,
  });
  assert.equal(next.finishReason, "suspended");
  assert.equal(f.calls.length, 0);
  assert.equal(f.events.find(e => e.status === "denied")?.summary, DENIED_TEXT);

  f.decide("always_approved");
  const end = await agent("2").resumeGenerate({ approvalId: "2" }, {
    runId: next.runId, toolCallId: f.cards[1].toolCallId, maxSteps: 6,
  });
  assert.equal(end.finishReason, "stop");
  assert.equal(f.cards.length, 2);
  const approved = f.calls.filter(([, , options]) => options?.inputResponses);
  assert.deepEqual(approved.map(([, args]) => args), [second, third].map(markdown_text => ({ channel, markdown_text })));
  assert.equal(f.events.filter(e => e.status === "completed").length, 2);
  await execute(f.tools(), third);
  assert.equal(f.cards.length, 3);
});

// Unit calls only need the part of Mastra's execution context used by the gate.
function execute(tools: ReturnType<typeof slackTools>["tools"], markdown_text: string, approvalId?: string) {
  const agent = { toolCallId: "mock", suspend: async () => {}, resumeData: approvalId ? { approvalId } : undefined };
  return tools[SEND].execute!({ markdown_text }, { agent } as any);
}

test("approval is bound to one unchanged draft and one resume", async () => {
  const f = fixture();
  await execute(f.tools(), first);
  for (const status of ["pending", "expired"]) {
    f.decide(status);
    await assert.rejects(async () => execute(f.tools("1"), first, "1"));
  }
  f.decide("approved");
  await assert.rejects(async () => execute(f.tools("1"), second, "1"));
  await assert.rejects(async () => execute(f.tools("1"), first, "2"));
  assert.equal(f.calls.length, 0);

  const tools = f.tools("1");
  await execute(tools, first, "1");
  await assert.rejects(async () => execute(tools, first, "1"));
  await execute(tools, second);
  assert.equal(f.cards.length, 2);
  assert.equal(f.calls.length, 2); // One challenge and one accepted response.
});

test("always allow cannot repeat a previously denied draft", async () => {
  const f = fixture();
  await execute(f.tools(), second);
  f.decide("always_approved");
  const tools = f.tools("1", [JSON.stringify({ channel, markdown_text: first })]);
  await execute(tools, second, "1");
  await execute(tools, first);
  assert.ok(f.calls.every(([, args]) => args.markdown_text === second));
});

test("an edit changes only the signed message after matching the suspended draft", async () => {
  const edited = "Sam, please wait.\nI’ll confirm tomorrow.";
  const f = fixture(edited);
  await execute(f.tools(), first);
  f.decide("approved");
  await assert.rejects(async () => execute(f.tools("1"), second, "1"));
  assert.equal(f.calls.length, 0);
  await execute(f.tools("1"), first, "1");
  assert.equal(f.calls.length, 2);
  for (const [, args] of f.calls) assert.deepEqual(args, { channel, markdown_text: edited });
  assert.deepEqual(f.cards[0].fullArgs, { channel, markdown_text: first });
});

test("invalid or previously denied edits cannot reach Slack", async () => {
  for (const edit of [" ", "x".repeat(3001), second]) {
    const f = fixture(edit);
    await execute(f.tools(), first);
    f.decide("approved");
    const tools = f.tools("1", [JSON.stringify({ channel, markdown_text: second })]);
    await assert.rejects(async () => execute(tools, first, "1"));
    assert.equal(f.calls.length, 0);
  }
});

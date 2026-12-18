import { receiptFacts } from "./receiptFacts";

// Whitelisted events from the Dec 18 denial run. Replay pacing leaves time
// to read the draft. No Slack IDs, private history, or backend URLs are copied.
const read = "SLACK_FETCH_CONVERSATION_HISTORY";
const send = "SLACK_SEND_MESSAGE";
const message = "Test draft for approval review.";
const events = [
  { seq: 1, offsetMs: 0, kind: "tool_call", toolSlug: read, status: "running", summary: "Reading the Slack test channel" },
  { seq: 2, offsetMs: 932, kind: "tool_result", toolSlug: read, status: "completed", summary: "Read 10 messages" },
  { seq: 3, offsetMs: 2900, kind: "tool_call", toolSlug: send, status: "running", summary: "Drafted a Slack message", argsPreview: message },
  { seq: 4, offsetMs: 3600, kind: "approval_requested", toolSlug: send, status: "pending", summary: "Waiting for approval to post in the test channel", argsPreview: message },
  { seq: 5, offsetMs: 9000, kind: "approval_decided", toolSlug: send, status: "denied", summary: "You denied this message" },
  { seq: 6, offsetMs: 9700, kind: "tool_result", toolSlug: send, status: "denied", summary: "You denied this message. It wasn’t sent." },
];

export const recording = {
  prompt: "Read the test channel and request approval to post one message",
  events, message, channel: "the Slack test channel", receipt: receiptFacts(events),
};

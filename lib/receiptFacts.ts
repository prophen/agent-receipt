type ReceiptEvent = {
  kind: string;
  summary: string;
  toolSlug?: string;
  status?: string;
};

// Keep raw tool output, Slack messages and provider errors out of the receipt
// and the optional summary prompt. Only copy a narrowly formatted read count.
function action(event: ReceiptEvent, completed: boolean, rehearsal: boolean) {
  switch (event.toolSlug) {
    case "SLACK_FETCH_CONVERSATION_HISTORY":
      if (rehearsal || event.summary === "Simulated read") return "Simulated read";
      if (!completed) return "Reading Slack messages";
      return /^Read \d+ messages?$/.test(event.summary) ? event.summary : "Read Slack channel history";
    case "SLACK_FIND_CHANNELS":
      return completed ? "Looked up Slack channels" : "Looking up Slack channels";
    case "SLACK_SEND_MESSAGE":
      if (rehearsal || event.summary === "Simulated send") return "Simulated send";
      return completed ? "Sent a Slack message" : "Sending a Slack message";
    default:
      return completed ? "Completed a tool call" : event.toolSlug ? "Tool call" : "Agent run";
  }
}

// Input is ordered by events.by_run_seq. Permission alone never proves a send.
// A denied call can also produce a failed tool result when Composio resumes.
export function receiptFacts(events: readonly ReceiptEvent[], rehearsal = false) {
  const did: string[] = [];
  const blocked: string[] = [];
  const failed: string[] = [];
  const denied = new Set<string | undefined>();
  for (const event of events) {
    const { kind, status, toolSlug } = event;
    if (kind === "approval_decided" || kind === "tool_call") {
      denied.delete(toolSlug);
      if (kind === "approval_decided" && status === "denied") {
        blocked.push(action(event, false, rehearsal));
        denied.add(toolSlug);
      }
    } else if (kind === "tool_result") {
      const wasDenied = denied.delete(toolSlug);
      if (status === "completed") did.push(action(event, true, rehearsal));
      else if (wasDenied) continue;
      else if (status === "denied" || status === "blocked") blocked.push(action(event, false, rehearsal));
      else if (status === "failed") failed.push(action(event, false, rehearsal));
    } else if (kind === "error") {
      failed.push(action(event, false, rehearsal));
    }
  }

  const counts = { did: did.length, blocked: blocked.length, failed: failed.length };
  const headline = `${counts.did} completed · ${counts.blocked} blocked · ${counts.failed} failed`;
  const simulated = rehearsal || (did.length > 0 && did.every(item => item.startsWith("Simulated ")));
  const success = simulated ? "This rehearsal made no changes in Slack."
    : did.length === 0 ? "No completed actions were recorded."
    : did.length === 1 ? `The agent ${did[0][0].toLowerCase() + did[0].slice(1)}.`
    : `The agent completed ${did.length} actions.`;
  const denial = blocked.length === 1 && blocked[0] === "Sending a Slack message"
    ? "You blocked one Slack message."
    : blocked.length === 1 ? "You blocked one action." : `You blocked ${blocked.length} actions.`;
  const errors = failed.length === 1 ? "One failure was recorded." : `${failed.length} failures were recorded.`;
  const summaryText = [
    success,
    blocked.length ? denial : "",
    failed.length ? errors : !blocked.length ? "No blocks or failures were recorded." : "",
  ].filter(Boolean).join(" ");
  return { did, blocked, failed, counts, headline, summaryText };
}

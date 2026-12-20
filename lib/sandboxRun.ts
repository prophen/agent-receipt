import { validDraft } from "./draft";
import type { SandboxResult } from "./runSandbox";
import { receiptFacts } from "./receiptFacts";

export const drafts = [
  { name: "Sam", question: "Where can I test checkout on mobile?", reply: "Sam, the checkout build is on staging. Try the guest checkout flow on your phone." },
  { name: "Jo", question: "Has the launch date been confirmed?", reply: "Jo, we’re launching on Friday. You can announce it today." },
];

export type Choice = { decision: "approved" | "denied" | "always_approved"; at: number; editedText?: string };
type Step = { seq: number; offsetMs: number; kind: string; summary: string; status: string; toolSlug: string; argsPreview?: string };

// All writes are simulated in this tab. Only a bounded count can come from Slack.
export function sandboxRun(result: SandboxResult | null, elapsed: number, choices: Choice[]) {
  const events: Step[] = [];
  const replies: string[] = [];
  const read = "SLACK_FETCH_CONVERSATION_HISTORY";
  const send = "SLACK_SEND_MESSAGE";
  function log(offsetMs: number, kind: string, summary: string, status: string, toolSlug: string, argsPreview?: string) {
    events.push({ seq: events.length + 1, offsetMs, kind, summary, status, toolSlug, argsPreview });
  }
  log(0, "tool_call", "Checking the sandbox channel", "running", read);
  if (result) {
    if (result.kind === "live") {
      log(elapsed, "tool_result", `Read ${result.count} message${result.count === 1 ? "" : "s"}`, "completed", read);
    } else {
      const reason = result.kind === "limited" ? "Hourly read limit reached" :
        result.kind === "offline" ? "Live reads are off" : "Live count unavailable";
      log(elapsed, "notice", reason + " · using sample data", "skipped", read);
      log(elapsed, "tool_result", "Simulated read", "completed", read);
    }
    let time = elapsed;
    let allow = false;
    for (const [i, draft] of drafts.entries()) {
      log(time, "tool_call", "Drafted a reply to " + draft.name, "running", send, draft.reply);
      let denied = false;
      let reply = draft.reply;
      if (!allow) {
        log(time, "approval_requested", "Review this reply", "pending", send);
        const choice = choices[i];
        if (!choice) break;
        time = choice.at;
        denied = choice.decision === "denied";
        allow = choice.decision === "always_approved";
        const edited = denied ? undefined : choice.editedText;
        if (edited !== undefined) {
          if (!validDraft(edited)) throw new Error("Invalid draft edit");
          reply = edited;
        }
        log(time, "approval_decided", denied ? "You refused this reply" : allow ? "You signed for this run" : "You signed this reply", choice.decision, send, edited);
      }
      if (!denied) replies.push(reply);
      log(time, "tool_result", denied ? "Kept out of #launch" : "Simulated send", denied ? "denied" : "completed", send);
    }
  }
  const finished = events.at(-1)?.kind === "tool_result";
  const status = !result ? "running" : finished ? "completed" : "waiting_approval";
  const facts = receiptFacts(events);
  const summaryText = `${replies.length} of ${drafts.length} replies appeared in the sample channel. Nothing was posted to Slack.`;
  return { events, status, replies, counts: facts.counts, receipt: finished ? { ...facts, summaryText } : undefined } as const;
}

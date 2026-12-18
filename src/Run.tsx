import { Check, ChevronDown, CircleAlert, Clock3, MessageSquareText, Pause, Search, Send, Terminal, X } from "lucide-react";
import type { Doc } from "../convex/_generated/dataModel";

const statusLabels = {
  queued: "Queued", running: "Running", waiting_approval: "Awaiting approval",
  completed: "Completed", failed: "Failed", cancelled: "Cancelled",
};
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });
const started = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function Ticket({ label, prompt, status, startedAt, context }: {
  label: string; prompt: string; status: Doc<"runs">["status"]; startedAt?: number; context?: string;
}) {
  return (
    <section className="ticket">
      <div className="label">{label}</div>
      <h1>{prompt}</h1>
      <div className="meta">
        <span className={status} aria-live="polite">{statusLabels[status]}</span>
        {startedAt && <span><Clock3 size={14} />{started.format(startedAt)}</span>}
        {context && <span>{context}</span>}
      </div>
      <div className="stub" aria-hidden="true"><div /></div>
    </section>
  );
}

type FeedEvent = Pick<Doc<"events">, "seq" | "summary" | "kind" | "status" | "toolSlug" | "argsPreview">
  & ({ ts: number } | { offsetMs: number });

function eventStyle(event: FeedEvent) {
  if (event.status === "denied") return { Icon: X, tone: "blocked" };
  if (event.kind === "error" || event.status === "failed") return { Icon: CircleAlert, tone: "blocked" };
  if (event.kind === "approval_requested") return { Icon: Pause, tone: "pending" };
  if (event.kind === "tool_result" || event.kind === "approval_decided") return { Icon: Check, tone: "done" };
  const Icon = event.toolSlug === "SLACK_SEND_MESSAGE" ? Send
    : event.toolSlug === "SLACK_FETCH_CONVERSATION_HISTORY" ? MessageSquareText
    : event.toolSlug === "SLACK_FIND_CHANNELS" ? Search : Terminal;
  return { Icon, tone: "call" };
}

function Step({ event }: { event: FeedEvent }) {
  const { Icon, tone } = eventStyle(event);
  return (
    <li className={tone}>
      <details>
        <summary>
          <span className="symbol"><Icon size={17} /></span>
          <strong>{event.summary}</strong>
          {"ts" in event
            ? <time dateTime={new Date(event.ts).toISOString()}>{clock.format(event.ts)}</time>
            : <time dateTime={`PT${event.offsetMs / 1000}S`}>+{(event.offsetMs / 1000).toFixed(1)}s</time>}
          <ChevronDown className="arrow" size={16} />
        </summary>
        <div className="detail">
          <code>{[event.toolSlug, event.kind, event.status].filter(Boolean).join(" · ")}</code>
          {event.argsPreview && <p>{event.argsPreview}</p>}
        </div>
      </details>
    </li>
  );
}

export function Activity({ events }: { events: FeedEvent[] | undefined }) {
  return (
    <>
      <div className="heading">
        <h2>Activity</h2><small>Newest first</small>
      </div>
      <ol aria-label="Run activity" aria-live="polite" aria-relevant="additions">
        {events?.slice().reverse().map(event => <Step key={event.seq} event={event} />)}
      </ol>
      {!events ? <p>Loading events…</p> : events.length === 0 && <p>Waiting for the first event…</p>}
    </>
  );
}

export function Draft({ channel, message }: { channel: string; message: string }) {
  return <>
    <h2>Post to <bdi>{channel}</bdi>?</h2>
    <blockquote dir="auto">{message}</blockquote>
  </>;
}

type Outcome = { summaryText: string; did: string[]; blocked: string[]; failed: string[] };

export function Receipt({ receipt }: { receipt: Outcome }) {
  return (
    <section className="receipt" aria-live="polite">
      <h2>Run receipt</h2>
      <p>{receipt.summaryText}</p>
      {(["did", "blocked", "failed"] as const).map(group =>
        <div className={`outcome ${group}`} key={group}>
          <h3>{{ did: "Did", blocked: "Blocked", failed: "Failed" }[group]} <span>{receipt[group].length}</span></h3>
          {receipt[group].length > 0 &&
            <ul>{receipt[group].map((fact, i) => <li key={i}>{fact}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}

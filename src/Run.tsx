import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Doc } from "../convex/_generated/dataModel";

// Till Tape: the run prints as a receipt, and every Slack post waits on a slip
// until the owner signs or refuses it. Mono type is only for what a receipt prints.

type Status = Doc<"runs">["status"];
export const statusLabels: Record<Status, string> = {
  queued: "Queued", running: "Running", waiting_approval: "Waiting for you",
  completed: "Finished", failed: "Failed", cancelled: "Cancelled",
};
const started = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const SEND = "SLACK_SEND_MESSAGE";

export type FeedEvent = Pick<Doc<"events">, "seq" | "summary" | "kind" | "status" | "toolSlug" | "argsPreview">
  & ({ ts: number } | { offsetMs: number });
export type Outcome = { summaryText: string; did: string[]; blocked: string[]; failed: string[] };

// Live sends carry JSON args; rehearsals and the recording carry the message itself.
export function draftText(argsPreview?: string) {
  if (!argsPreview) return undefined;
  try {
    const args = JSON.parse(argsPreview);
    if (typeof args?.markdown_text === "string") return args.markdown_text as string;
  } catch { /* plain message */ }
  return argsPreview;
}

function seconds(events: FeedEvent[], event: FeedEvent) {
  const first = events[0];
  return "ts" in event && "ts" in first ? (event.ts - first.ts) / 1000 : "offsetMs" in event ? event.offsetMs / 1000 : 0;
}

function code(event: FeedEvent): [string, string] {
  const { kind, status } = event;
  if (kind === "approval_requested") return ["HOLD", "paused"];
  if (kind === "approval_decided") {
    return status === "denied" ? ["REFUSED", "deny"] : status === "always_approved" ? ["SIGNED+", "sign"] : ["SIGNED", "sign"];
  }
  if (kind === "error") return ["ERROR", "deny"];
  if (kind === "tool_result") {
    if (status === "completed") return ["OK", ""];
    if (status === "denied" || status === "blocked") return ["NOT SENT", "deny"];
    return ["FAILED", "deny"];
  }
  return ["", ""];
}

type DraftState = "pending" | "approved" | "denied" | "always_approved" | "auto" | "open";
const stamps: Partial<Record<DraftState, string>> = { approved: "SIGNED", always_approved: "SIGNED", auto: "AUTO", denied: "NOT SENT" };

// Follow each drafted send to its decision, if it has one yet.
function draftState(events: FeedEvent[], index: number): { state: DraftState; editedText?: string } {
  let state: DraftState = "open";
  for (const event of events.slice(index + 1)) {
    if (event.toolSlug !== SEND) continue;
    if (event.kind === "tool_call") break;
    if (event.kind === "approval_requested") state = "pending";
    if (event.kind === "approval_decided") return { state: event.status as DraftState, editedText: event.argsPreview };
    if (event.kind === "tool_result" && event.status === "completed" && state === "open") return { state: "auto" };
  }
  return { state };
}

function Line({ time, label, mark, tone, as: Tag = "li" }: { time: number; label: string; mark: string; tone: string; as?: "li" | "div" }) {
  return (
    <Tag className={`line ${tone}`}>
      <time>+{time.toFixed(1)}s</time>
      <span className="what"><span>{label}</span><span className="lead" aria-hidden="true" /></span>
      <b>{mark}</b>
    </Tag>
  );
}

export function Tape({ prompt, status, context, label, startedAt, events, receipt, lastText }: {
  prompt: string; status: Status; context: string; label: string; startedAt?: number;
  events: FeedEvent[] | undefined; receipt?: Outcome | null; lastText?: string;
}) {
  let reply = 0;
  return (
    <article className="tape" aria-label="Run receipt">
      <header>
        <div className="logo">AGENT RECEIPT</div>
        <small>{context}</small>
      </header>
      <hr />
      <div className="kv"><span>{label}</span>{startedAt && <span>{started.format(startedAt)}</span>}</div>
      <hr />
      <small>Task</small>
      <h1>{prompt}</h1>
      <hr />
      {!events ? <p className="note">Loading steps…</p> : events.length === 0 ? <p className="note">Nothing printed yet.</p> :
        <ol aria-label="Run steps" aria-live="polite" aria-relevant="additions">
          {events.map((event, index) => {
            const time = seconds(events, event);
            if (event.kind === "tool_call" && event.toolSlug === SEND) {
              reply++;
              const { state, editedText } = draftState(events, index);
              const original = draftText(event.argsPreview);
              const text = editedText ?? original;
              return (
                <li key={event.seq} className="drafted">
                  <Line as="div" time={time} label={event.summary} mark="" tone="" />
                  {state === "pending"
                    ? <p className="draft out">Reply {reply} is on the approval slip, waiting for you.</p>
                    : text && <p className={`draft ${state}`} dir="auto">
                      <span className="txt">{text}</span>
                      {stamps[state] && <span className={`stamp ${state}`}>{stamps[state]}</span>}
                    </p>}
                  {editedText && <details><summary>Edited · view original</summary><p dir="auto">{original}</p></details>}
                </li>
              );
            }
            const [mark, tone] = code(event);
            const text = event.kind === "approval_requested" ? "Needs your signature" : event.summary;
            return <Line key={event.seq} time={time} label={text} mark={mark} tone={tone} />;
          })}
        </ol>}
      {status === "running" && <p className="note">Waiting for the agent’s next step…</p>}
      {status === "queued" && <p className="note">Queued. The first step prints here.</p>}
      {status === "waiting_approval" && <p className="note">Paused until you sign or refuse.</p>}
      {receipt ? <Totals receipt={receipt} events={events?.length ?? 0} lastText={lastText} />
        : lastText && <p className="said">The agent said: “{lastText}”</p>}
    </article>
  );
}

function Totals({ receipt, events, lastText }: { receipt: Outcome; events: number; lastText?: string }) {
  return (
    <section className="totals" aria-live="polite">
      <h2 className="visually-hidden">Run receipt</h2>
      <hr className="double" />
      {(["did", "blocked", "failed"] as const).map(group =>
        <div className="group" key={group}>
          <h3><span>{group.toUpperCase()}</span><span>{receipt[group].length}</span></h3>
          {receipt[group].length > 0 && <ul>{receipt[group].map((fact, i) => <li key={i}>{fact}</li>)}</ul>}
        </div>
      )}
      <hr className="double" />
      <p className="summary">{receipt.summaryText}</p>
      {lastText && <p className="said">The agent said: “{lastText}”</p>}
      <p className="provenance">
        Counted from {events} logged event{events === 1 ? "" : "s"}. The summary is written only from these counts,
        so it can’t claim a post that didn’t happen.
      </p>
    </section>
  );
}

// Posting is the risky action, so it needs a short hold. Refusing stays a single tap.
export function HoldButton({ onHold, disabled, children }: { onHold: () => void; disabled?: boolean; children: ReactNode }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      onHold();
    }, 800);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const key = (event: KeyboardEvent) => event.key === " " || event.key === "Enter";
  return (
    <button type="button" className={`hold${holding ? " holding" : ""}`} disabled={disabled}
      onPointerDown={event => { event.preventDefault(); event.currentTarget.focus(); start(); }}
      onBlur={stop} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={event => event.preventDefault()}
      onKeyDown={event => { if (key(event)) { event.preventDefault(); if (!event.repeat) start(); } }}
      onKeyUp={event => { if (key(event)) stop(); }}>
      <span className="fill" aria-hidden="true" />
      <span className="label">{children}<small>Press and hold</small></span>
    </button>
  );
}

export function Slip({ title, meta, message, children, label = "Approval slip" }: {
  title: ReactNode; meta?: ReactNode; message?: string; children?: ReactNode; label?: string;
}) {
  return (
    <section className="slip" aria-label={label}>
      <h2>{title}</h2>
      {meta && <p className="meta">{meta}</p>}
      {message && <blockquote dir="auto">{message}</blockquote>}
      {children}
    </section>
  );
}

export function Ledger({ status, counts, children }: {
  status: Status; counts: { did: number; blocked: number; failed: number }; children?: ReactNode;
}) {
  return (
    <section className="ledger-panel" aria-label="Run status">
      <p className={`state ${status}`} aria-live="polite">{statusLabels[status]}</p>
      <dl className="ledger">
        <div><dt>Did</dt><dd>{counts.did}</dd></div>
        <div><dt>Blocked</dt><dd>{counts.blocked}</dd></div>
        <div><dt>Failed</dt><dd>{counts.failed}</dd></div>
      </dl>
      {children}
    </section>
  );
}

// Desktop: status, tape and slip side by side. Phone: the slip docks under the tape
// while a decision is open, and comes first only before the first run. Once a run
// finishes, its receipt stays on top and the form for the next run sits below it.
export function Desk({ side, tape, slip, mode }: {
  side: ReactNode; tape: ReactNode; slip: ReactNode; mode: "deciding" | "starting" | "watching" | "finished";
}) {
  return (
    <div className={`desk ${mode}`}>
      <div className="side">{side}</div>
      <div className="tape-column">{tape}</div>
      <div className="slip-column">{slip}</div>
    </div>
  );
}

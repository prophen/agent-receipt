import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient, useConvexConnectionState, useQuery } from "convex/react";
import { Check, ChevronDown, CircleAlert, Clock3, MessageSquareText, Pause, ReceiptText, Search, Send, Terminal, X } from "lucide-react";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import "./style.css";

const statusLabels = {
  queued: "Queued", running: "Running", waiting_approval: "Awaiting approval",
  completed: "Completed", failed: "Failed", cancelled: "Cancelled",
};
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });
const started = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function eventStyle(event: Doc<"events">) {
  if (event.status === "denied") return { Icon: X, tone: "blocked" };
  if (event.kind === "error" || event.status === "failed") return { Icon: CircleAlert, tone: "blocked" };
  if (event.kind === "approval_requested") return { Icon: Pause, tone: "pending" };
  if (event.kind === "tool_result" || event.kind === "approval_decided") return { Icon: Check, tone: "done" };
  const Icon = event.toolSlug === "SLACK_SEND_MESSAGE" ? Send
    : event.toolSlug === "SLACK_FETCH_CONVERSATION_HISTORY" ? MessageSquareText
    : event.toolSlug === "SLACK_FIND_CHANNELS" ? Search : Terminal;
  return { Icon, tone: "call" };
}

function Step({ event }: { event: Doc<"events"> }) {
  const { Icon, tone } = eventStyle(event);
  return (
    <li className={tone}>
      <details>
        <summary>
          <span className="symbol"><Icon size={17} /></span>
          <strong>{event.summary}</strong>
          <time dateTime={new Date(event.ts).toISOString()}>{clock.format(event.ts)}</time>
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

function App() {
  const { isWebSocketConnected } = useConvexConnectionState();
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (isWebSocketConnected) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), 6000);
    return () => window.clearTimeout(timer);
  }, [isWebSocketConnected]);
  const run = useQuery(api.runs.latest);
  const events = useQuery(api.runs.listEvents, run ? { runId: run._id } : "skip");
  return (
    <main>
      <header>
        <span className="brand"><ReceiptText size={25} />Agent Receipt</span>
        <span className={isWebSocketConnected ? "online" : "offline"} role="status">
          {isWebSocketConnected ? "Live" : delayed ? "Reconnecting…" : "Connecting…"}
        </span>
      </header>
      {delayed && (
        <p role="alert">
          Can’t reach Convex. Retrying automatically.
          {import.meta.env.DEV && <> Check that <code>npm run backend</code> is running.</>}
          {" "}<button onClick={() => window.location.reload()}>Reload</button>
        </p>
      )}
      {run === undefined ? !delayed && <p>Loading activity…</p> : !run ? (
        <section><h1>No runs yet</h1><p>Run <code>npm run seed</code> in the project directory to stream a demo.</p></section>
      ) : (
        <>
          <section className="ticket">
            <div className="label">{run.demo ? "Demo run" : "Latest run"}</div>
            <h1>{run.prompt}</h1>
            <div className="meta">
              <span className={run.status}>{statusLabels[run.status]}</span>
              <span><Clock3 size={14} />{started.format(run.startedAt)}</span>
            </div>
            <div className="stub" aria-hidden="true"><div /></div>
          </section>
          <div className="heading">
            <h2>Activity</h2>
            <small>Newest first</small>
          </div>
          <ol aria-label="Run activity" aria-live="polite" aria-relevant="additions">
            {events?.slice().reverse().map(event => <Step key={event._id} event={event} />)}
          </ol>
          {!events ? <p>Loading events…</p> : events.length === 0 && <p>No events yet.</p>}
          {run.demo && <footer>Read-only demo · No messages are sent to Slack.</footer>}
        </>
      )}
    </main>
  );
}

const url = import.meta.env.VITE_CONVEX_URL;
const root = createRoot(document.getElementById("root")!);
root.render(url
  ? <ConvexProvider client={new ConvexReactClient(import.meta.env.DEV ? window.location.origin : url)}><App /></ConvexProvider>
  : <main>Start <code>npm run backend</code>, then restart Vite to load the local Convex URL.</main>);

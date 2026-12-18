import { useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Pause, Play, RotateCcw } from "lucide-react";
import { api } from "../convex/_generated/api";
import { Activity, Draft, Receipt, Ticket } from "./Run";

function Sandbox({ connected }: { connected: boolean }) {
  const trySandbox = useAction(api.replay.trySandbox);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState("");

  async function readSandbox() {
    setPending(true);
    setOutcome("");
    try {
      const visitor = localStorage.getItem("sandboxVisitor") || crypto.randomUUID();
      localStorage.setItem("sandboxVisitor", visitor);
      setOutcome(await trySandbox({ visitor }));
    } catch (error) {
      setOutcome(error instanceof ConvexError ? String(error.data) : "Couldn’t read the sandbox. Try again later.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="sandbox">
      <div className="controls">
        <div>
          <h2>Try a live Slack read</h2>
          <small>Count recent messages without showing their contents.</small>
        </div>
        <button onClick={readSandbox} disabled={pending || !connected}>
          {pending ? "Counting…" : "Run on a sandbox channel"}
        </button>
      </div>
      <p aria-live="polite">{outcome}</p>
    </section>
  );
}

export function Replay({ connected }: { connected: boolean }) {
  const replay = useQuery(api.replay.get);
  const [count, setCount] = useState(1);
  const [paused, setPaused] = useState(false);
  const events = replay?.events;
  useEffect(() => {
    if (paused || !events || count >= events.length) return;
    const delay = events[count].offsetMs - events[count - 1].offsetMs;
    const tick = window.setTimeout(() => setCount(count + 1), delay);
    return () => window.clearTimeout(tick);
  }, [events, count, paused]);

  if (!replay || !events) return <p>Loading replay…</p>;
  const visible = events.slice(0, count);
  const finished = count >= events.length;
  const decision = visible.find(event => event.kind === "approval_decided");
  const requested = visible.some(event => event.kind === "approval_requested");
  const status = finished ? "completed" : requested && !decision ? "waiting_approval" : "running";

  return (
    <>
      <Ticket prompt={replay.prompt} label="Read-only replay" status={status}
        context="Recorded Slack read · Simulated approval" />
      <div className="playback">
        {finished
          ? <button className="secondary" onClick={() => { setCount(1); setPaused(false); }}>
              <RotateCcw size={15} /> Replay
            </button>
          : <button className="secondary" onClick={() => setPaused(!paused)}>
              {paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}
            </button>}
        <progress aria-label="Replay progress" max={events.length} value={count} />
        {!finished && <button className="quiet" onClick={() => setCount(events.length)}>Skip to receipt</button>}
      </div>
      {requested && <section className="approval">
        <div className="label">Simulated approval</div>
        <Draft channel={replay.channel} message={replay.message} />
        <strong aria-live="polite">{decision?.summary ?? "Waiting for the simulated decision…"}</strong>
      </section>}
      {finished && <Receipt receipt={replay.receipt} />}
      {replay.sandboxEnabled && <Sandbox connected={connected} />}
      <Activity events={visible} />
    </>
  );
}

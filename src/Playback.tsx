import { useEffect, useState, type ReactNode } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { receiptFacts } from "../lib/receiptFacts";
import { Desk, Ledger, Slip, Tape } from "./Run";
import type { recording } from "../lib/recording";

export function Playback({ replay, children }: { replay: typeof recording; children?: ReactNode }) {
  const [count, setCount] = useState(1);
  const [paused, setPaused] = useState(false);
  const events = replay.events;
  useEffect(() => {
    if (paused || count >= events.length) return;
    const delay = events[count].offsetMs - events[count - 1].offsetMs;
    const tick = window.setTimeout(() => setCount(count + 1), delay);
    return () => window.clearTimeout(tick);
  }, [events, count, paused]);

  const visible = events.slice(0, count);
  const finished = count >= events.length;
  const decision = visible.find(event => event.kind === "approval_decided");
  const requested = visible.some(event => event.kind === "approval_requested");
  const status = finished ? "completed" : requested && !decision ? "waiting_approval" : "running";

  const controls = (
    <div className="playback">
      {finished
        ? <button className="secondary" onClick={() => { setCount(1); setPaused(false); }}>
            <RotateCcw size={15} aria-hidden="true" /> Replay
          </button>
        : <button className="secondary" onClick={() => setPaused(!paused)}>
            {paused ? <><Play size={15} aria-hidden="true" /> Resume</> : <><Pause size={15} aria-hidden="true" /> Pause</>}
          </button>}
      <progress aria-label="Replay progress" max={events.length} value={count} />
      {!finished && <button className="quiet" onClick={() => setCount(events.length)}>Skip to receipt</button>}
    </div>
  );

  const slip = requested
    ? <Slip label="Recorded approval slip" title={<>Post this reply in <bdi>{replay.channel}</bdi>?</>}
        meta="Recorded request. This replay can’t post anything." message={replay.message}>
        <p className={`recorded ${decision?.status ?? "waiting"}`} aria-live="polite">
          {decision ? <><b>{decision.status === "denied" ? "NOT SENT" : "SIGNED"}</b>{decision.summary}</> : "Waiting for the recorded decision…"}
        </p>
      </Slip>
    : <Slip title="Nothing to sign yet" meta="The recorded run stops here when the agent asks to post in Slack." />;

  return (
    <Desk mode={requested && !decision ? "deciding" : "watching"}
      side={<Ledger status={status} counts={receiptFacts(visible).counts}>
        <p>A recorded Slack run. Reads print on their own; the draft waits for a signature.</p>
        {controls}
        {children}
      </Ledger>}
      tape={<Tape prompt={replay.prompt} status={status} label="Read-only replay"
        context="Recorded Slack run · playback times adjusted" events={visible}
        receipt={finished ? replay.receipt : undefined} />}
      slip={slip} />
  );
}

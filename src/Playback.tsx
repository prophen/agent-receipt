import { useEffect, useState, type ReactNode } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Activity, Draft, Receipt, Ticket } from "./Run";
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

  return (
    <>
      <Ticket prompt={replay.prompt} label="Read-only replay" status={status}
        context="Recorded Slack run · Playback times adjusted" />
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
        <div className="label">Recorded approval request</div>
        <Draft channel={replay.channel} message={replay.message} />
        <strong aria-live="polite">{decision?.summary ?? "Waiting for the recorded decision…"}</strong>
      </section>}
      {finished && <Receipt receipt={replay.receipt} />}
      {children}
      <Activity events={visible} />
    </>
  );
}

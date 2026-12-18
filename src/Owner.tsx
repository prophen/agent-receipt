import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { Activity, Draft, Receipt, Ticket } from "./Run";

type Mode = NonNullable<Doc<"runs">["mode"]>;
const modes = {
  rehearsal: { title: "Rehearsal", hint: "Sample messages only. No Slack posts or model charges." },
  read: { title: "Read only", hint: "Read up to 10 test channel messages. Uses a paid model." },
  reply: { title: "Draft replies", hint: "Uses a paid model. Approved replies post to the Slack test channel." },
};
const sample = "Follow up on unanswered questions in the test channel.";

function TaskForm({ owner, connected, setup }: { owner: string; connected: boolean; setup: string | null }) {
  const submit = useMutation(api.runs.submit);
  const [mode, setMode] = useState<Mode>("rehearsal");
  const [task, setTask] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const rehearsal = mode === "rehearsal";
  const prompt = rehearsal ? sample : task.trim();
  const disabled = !connected || sending || (!rehearsal && !!setup) || !prompt;

  return (
    <form className="task" onSubmit={async event => {
      event.preventDefault();
      if (disabled) return;
      setSending(true);
      setError("");
      try {
        await submit({ owner, prompt, mode });
        setTask("");
      } catch (err) {
        setError(err instanceof ConvexError ? String(err.data) : "Couldn’t start the task. Please try again.");
      } finally {
        setSending(false);
      }
    }}>
      <h2>Ask the Slack agent</h2>
      <div className="modes" role="group" aria-label="Task mode">
        {(Object.keys(modes) as Mode[]).map(option =>
          <button key={option} type="button" aria-pressed={mode === option} disabled={sending}
            onClick={() => { setMode(option); setError(""); }}>{modes[option].title}</button>
        )}
      </div>
      {rehearsal ? <p className="sample">{sample}</p> :
        <textarea aria-label="Task" id="task" rows={2} maxLength={500} value={task}
          disabled={sending} placeholder={mode === "reply" ? sample : "Which questions still need a reply?"}
          aria-describedby="scope setup" onChange={event => setTask(event.target.value)} />}
      <div className="controls">
        <small id="scope">{modes[mode].hint}</small>
        <button disabled={disabled}>{sending ? "Starting…" : rehearsal ? "Start rehearsal" : "Run task"}</button>
      </div>
      <small id="setup" aria-live="polite">{!rehearsal && setup}</small>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

type Decision = "approved" | "denied" | "always_approved";
type Request = Pick<Doc<"approvals">, "_id" | "toolSlug"> & { channel?: string; message?: string };

function ApprovalCard({ owner, request, enabled, rehearsal }: {
  owner: string; request: Request; enabled: boolean; rehearsal: boolean;
}) {
  const decide = useMutation(api.runs.decide);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { _id, toolSlug, channel, message } = request;
  const disabled = pending || !enabled;
  const complete = toolSlug === "SLACK_SEND_MESSAGE" && channel && message;

  async function respond(decision: Decision) {
    if (disabled || (!complete && decision !== "denied")) return;
    setPending(true);
    setError("");
    try {
      await decide({ owner, approvalId: _id, decision });
    } catch (error) {
      setError(error instanceof ConvexError ? String(error.data) : "Couldn’t save your decision. Please try again.");
      setPending(false);
    }
  }

  return (
    <section className="approval" aria-label="Approval request">
      <div className="label">{rehearsal ? "Rehearsal · No Slack post" : "Slack · Live send"}</div>
      {complete ? <Draft channel={channel} message={message} />
        : <p role="alert">The full message or channel is unavailable. You can only deny this request.</p>}
      <div className="choices">
        {complete && <button onClick={() => respond("approved")} disabled={disabled}>Approve</button>}
        <button className="deny" onClick={() => respond("denied")} disabled={disabled}>Deny</button>
      </div>
      {complete && <>
        <button className="quiet always" onClick={() => respond("always_approved")} disabled={disabled}>
          Always allow this tool for this run
        </button>
        <small className="scope">Always allow approves this reply and any remaining Slack sends in this run.</small>
      </>}
      {pending && <small aria-live="polite">Saving your decision…</small>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function Owner({ owner, connected, setup }: { owner: string; connected: boolean; setup: string | null }) {
  const run = useQuery(api.runs.latest, { owner });
  const args = run ? { runId: run._id, owner } : "skip";
  const events = useQuery(api.runs.listEvents, args);
  const approvals = useQuery(api.runs.listApprovals, args);
  const receipt = useQuery(api.receipts.get, args);
  if (run === undefined) return <p>Loading activity…</p>;

  const busy = run?.mode && ["queued", "running", "waiting_approval"].includes(run.status);
  const rehearsal = run?.mode === "rehearsal";
  const pending = approvals?.filter(a => a.status === "pending");
  const form = <TaskForm owner={owner} connected={connected} setup={setup} />;

  return (
    <>
      {!busy && form}
      {run && <>
        <Ticket label={run.demo ? "Demo run" : rehearsal ? "Rehearsal" : "Latest run"} prompt={run.prompt}
          status={run.status} startedAt={run.startedAt} context={rehearsal ? "No Slack posts" : undefined} />
        {pending?.map(request => <ApprovalCard key={request._id} request={request}
          owner={owner} enabled={connected && run.status === "waiting_approval"} rehearsal={rehearsal} />)}
        {run.lastText && <section className="answer" aria-live="polite">
          <h2>Agent response</h2><p>{run.lastText}</p>
        </section>}
        {receipt && <Receipt receipt={receipt} />}
        <Activity key={run._id} events={events} />
        {run.demo && <footer>Read-only demo · No messages are sent to Slack.</footer>}
      </>}
    </>
  );
}

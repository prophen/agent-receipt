import { DraftEditor } from "./DraftEditor";
import { validDraft } from "../lib/draft";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { receiptFacts } from "../lib/receiptFacts";
import { Desk, HoldButton, Ledger, Slip, Tape } from "./Run";

type Mode = NonNullable<Doc<"runs">["mode"]>;
const modes = {
  rehearsal: { title: "Rehearsal", hint: "Sample messages only. No Slack posts or model charges." },
  read: { title: "Read only", hint: "Reads up to 10 test channel messages. Uses a paid model." },
  reply: { title: "Draft replies", hint: "Uses a paid model. Replies you sign post to the Slack test channel." },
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
    <form className="slip task" aria-label="Start a run" onSubmit={async event => {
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
      <h2>Start a run</h2>
      <div className="modes" role="group" aria-label="Task mode">
        {(Object.keys(modes) as Mode[]).map(option =>
          <button key={option} type="button" aria-pressed={mode === option} disabled={sending}
            onClick={() => { setMode(option); setError(""); }}>{modes[option].title}</button>
        )}
      </div>
      {rehearsal ? <blockquote>{sample}</blockquote> :
        <textarea aria-label="Task" id="task" rows={3} maxLength={500} value={task}
          disabled={sending} placeholder={mode === "reply" ? sample : "Which questions still need a reply?"}
          aria-describedby="scope setup" onChange={event => setTask(event.target.value)} />}
      <p className="meta" id="scope">{modes[mode].hint}</p>
      <button className="primary" disabled={disabled}>{sending ? "Starting…" : rehearsal ? "Start rehearsal" : "Run task"}</button>
      <small id="setup" aria-live="polite">{!rehearsal && setup}</small>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

type Decision = "approved" | "denied" | "always_approved";
type Request = Pick<Doc<"approvals">, "_id" | "toolSlug"> & { channel?: string; message?: string };

function ApprovalSlip({ owner, request, enabled, rehearsal, editable }: {
  owner: string; request: Request; enabled: boolean; rehearsal: boolean; editable: boolean;
}) {
  const decide = useMutation(api.runs.decide);
  const [pending, setPending] = useState(false);
  const [always, setAlways] = useState(false);
  const [error, setError] = useState("");
  const { _id, toolSlug, channel, message } = request;
  const [text, setText] = useState(message ?? "");
  const disabled = pending || !enabled;
  const complete = toolSlug === "SLACK_SEND_MESSAGE" && channel && message;

  async function respond(decision: Decision) {
    if (disabled || ((!complete || !validDraft(text)) && decision !== "denied")) return;
    setPending(true);
    setError("");
    try {
      const editedText = decision !== "denied" && text !== message ? text : undefined;
      await decide({ owner, approvalId: _id, decision, editedText });
    } catch (error) {
      setError(error instanceof ConvexError ? String(error.data) : "Couldn’t save your decision. Please try again.");
      setPending(false);
    }
  }

  const where = rehearsal ? "Rehearsal: nothing reaches Slack." : "Signing posts this to Slack as you.";
  return (
    <Slip title={complete ? <>Post this reply in <bdi>{channel}</bdi>?</> : "Review this Slack post"}
      meta={where} message={complete && !editable ? message : undefined}>
      {complete && editable && <DraftEditor original={message!} value={text} onChange={setText} disabled={disabled} />}
      {!complete && <p role="alert">The full message or channel is unavailable. You can only refuse this request.</p>}
      <div className="choices">
        {complete && <HoldButton key={JSON.stringify([text, always])} disabled={disabled || !validDraft(text)} onHold={() => respond(always ? "always_approved" : "approved")}>
          {always ? "Post all" : "Post reply"}
        </HoldButton>}
        <button type="button" className="refuse" onClick={() => respond("denied")} disabled={disabled}>
          Don’t post<small>One tap</small>
        </button>
      </div>
      {complete && <label className="check">
        <input type="checkbox" checked={always} disabled={disabled} onChange={event => setAlways(event.target.checked)} />
        <span>Also post later replies in this run without asking</span>
      </label>}
      <p className="hint">Refusing is instant, and the agent is told you said no. Posting needs a short hold so a stray tap can’t send anything.</p>
      {pending && <small aria-live="polite">Saving your decision…</small>}
      {error && <p role="alert">{error}</p>}
    </Slip>
  );
}

export function Owner({ owner, connected, setup }: { owner: string; connected: boolean; setup: string | null }) {
  const run = useQuery(api.runs.latest, { owner });
  const args = run ? { runId: run._id, owner } : "skip";
  const events = useQuery(api.runs.listEvents, args);
  const approvals = useQuery(api.runs.listApprovals, args);
  const receipt = useQuery(api.receipts.get, args);
  if (run === undefined) return <p className="loading">Loading activity…</p>;

  const busy = !!run?.mode && ["queued", "running", "waiting_approval"].includes(run.status);
  const rehearsal = run?.mode === "rehearsal";
  const request = approvals?.find(a => a.status === "pending");
  const counts = receipt ? { did: receipt.did.length, blocked: receipt.blocked.length, failed: receipt.failed.length }
    : receiptFacts(events ?? [], rehearsal).counts;
  const context = run?.demo ? "Demo run · nothing is sent to Slack" : rehearsal ? "Rehearsal · nothing is posted to Slack"
    : run?.mode === "reply" ? "Live run · signed replies post to Slack" : "Live run · read only";

  const slip = request && run
    ? <ApprovalSlip key={request._id} request={request} owner={owner}
        enabled={connected && run.status === "waiting_approval"} rehearsal={rehearsal} editable={rehearsal || run.mode === "reply"} />
    : !busy ? <TaskForm owner={owner} connected={connected} setup={setup} />
    : <Slip title="Nothing to sign" meta="The agent is reading or drafting. Any Slack post stops here first." />;

  return (
    <Desk mode={request ? "deciding" : busy ? "watching" : run ? "finished" : "starting"}
      side={<Ledger status={run?.status ?? "queued"} counts={counts}>
        <p>Reads and drafts print on their own. A Slack post stops the tape until you sign or refuse it.</p>
      </Ledger>}
      tape={run
        ? <Tape key={run._id} prompt={run.prompt} status={run.status} context={context}
            label={run.demo ? "Demo run" : "Latest run"} startedAt={run.startedAt}
            events={events} receipt={receipt} lastText={run.lastText} />
        : <article className="tape empty"><header><div className="logo">AGENT RECEIPT</div><small>No runs yet</small></header>
            <hr /><p className="note">Start a run and each step prints here.</p></article>}
      slip={slip} />
  );
}

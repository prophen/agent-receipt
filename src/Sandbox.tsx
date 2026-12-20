import { DraftEditor } from "./DraftEditor";
import { validDraft } from "../lib/draft";
import { useRef, useState } from "react";
import { Playback } from "./Playback";
import { Desk, HoldButton, Ledger, Slip, Tape } from "./Run";
import type { recording } from "../lib/recording";
import type { SandboxResult } from "../lib/runSandbox";
import { drafts, sandboxRun, type Choice } from "../lib/sandboxRun";

type Reader = (visitor: string) => Promise<SandboxResult>;

function visitorId() {
  const key = "sandboxVisitor";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const visitor = crypto.randomUUID();
  localStorage.setItem(key, visitor);
  return visitor;
}

export function Sandbox({ replay, read }: { replay: typeof recording; read: Reader }) {
  const [session, setSession] = useState<{ started: number; elapsed: number; result: SandboxResult | null }>();
  const [choices, setChoices] = useState<Choice[]>([]);
  const [always, setAlways] = useState(false);
  const [edit, setEdit] = useState<string>();
  const active = useRef(false);

  async function start() {
    if (active.current) return;
    active.current = true;
    const started = Date.now();
    setSession({ started, elapsed: 0, result: null });
    let result: SandboxResult;
    let timer: number | undefined;
    try {
      result = await Promise.race([
        read(visitorId()),
        new Promise<SandboxResult>(resolve => {
          timer = window.setTimeout(() => resolve({ kind: "unavailable" }), 12000);
        }),
      ]);
    } catch {
      result = { kind: "unavailable" };
    } finally {
      window.clearTimeout(timer);
      active.current = false;
    }
    setSession({ started, elapsed: Date.now() - started, result });
  }

  if (!session) return (
    <Playback replay={replay}>
      <section className="sandbox">
        <h2>Your turn to sign</h2>
        <p>Count up to 10 messages in a Slack test channel, then review two fictional replies. Nothing posts to Slack.</p>
        <button className="launch" onClick={start}>Run on a sandbox channel</button>
      </section>
    </Playback>
  );

  const { started, elapsed, result } = session;
  const { status, events, counts, replies, receipt } = sandboxRun(result, elapsed, choices);
  const draft = drafts[choices.length];
  const text = edit ?? draft?.reply;
  const source = !result ? "Checking Slack…" : result.kind === "live" ? "Live count · fictional replies" : "Sample data · offline";
  function decide(decision: Choice["decision"]) {
    if (decision !== "denied" && !validDraft(text)) return;
    const editedText = decision !== "denied" && text !== draft.reply ? text : undefined;
    setChoices(previous => previous.length === choices.length
      ? [...previous, { decision, editedText, at: Date.now() - started }] : previous);
    setEdit(undefined);
    setAlways(false);
  }
  function reset() {
    setChoices([]);
    setEdit(undefined);
    setAlways(false);
    window.scrollTo(0, 0);
  }

  const slip = !result
    ? <Slip title="Counting messages…" meta="Only the count leaves the server. The sample replies stay in this tab." />
    : receipt
      ? <Slip title="Sample channel · #launch" meta="Only the replies you allowed appear here.">
          {replies.map((reply, index) => <blockquote key={index}>{reply}</blockquote>)}
          {!replies.length && <p>No replies were added.</p>}
          <button className="primary" onClick={reset}>Try different decisions</button>
        </Slip>
      : <Slip key={draft.name} title={`Reply to ${draft.name} in #launch?`} meta={`Sample question · “${draft.question}”`}>
          <DraftEditor original={draft.reply} value={text} onChange={setEdit} />
          <div className="choices">
            <HoldButton key={JSON.stringify([text, always])} disabled={!validDraft(text)} onHold={() => decide(always ? "always_approved" : "approved")}>{always ? "Sign both" : "Sign reply"}</HoldButton>
            <button type="button" className="refuse" onClick={() => decide("denied")}>Don’t post<small>One tap</small></button>
          </div>
          {choices.length === 0 && <label className="check">
            <input type="checkbox" checked={always} onChange={event => setAlways(event.target.checked)} />
            Allow the next reply without asking
          </label>}
          <small>Sandbox only. Signing adds the reply to this tab, never to Slack.</small>
        </Slip>;

  return <Desk mode={receipt ? "finished" : result ? "deciding" : "watching"}
    side={<Ledger status={status} counts={counts}>
      <p>The launch date hasn’t been confirmed. Check each reply before signing.</p>
      <div className="playback">
        <button className="secondary" disabled={!result} onClick={() => { reset(); setSession(undefined); }}>Back to replay</button>
        {receipt && <button className="quiet" onClick={reset}>Try again</button>}
      </div>
    </Ledger>}
    tape={<Tape prompt="Answer the checkout questions in #launch. Keep the unconfirmed launch date private."
      label="Interactive sandbox" status={status} events={events} receipt={receipt} context={source} />}
    slip={slip} />;
}

import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import { Playback } from "./Playback";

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
  if (!replay) return <p>Loading replay…</p>;
  return <Playback replay={replay}>{replay.sandboxEnabled && <Sandbox connected={connected} />}</Playback>;
}

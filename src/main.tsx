import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient, useConvexConnectionState, useQuery } from "convex/react";
import { LockKeyhole, ReceiptText } from "lucide-react";
import { api } from "../convex/_generated/api";
import { Owner } from "./Owner";
import { Replay } from "./Replay";
import "./style.css";

const sessionKey = "receipt.owner";

function App() {
  const { isWebSocketConnected: connected } = useConvexConnectionState();
  const [delayed, setDelayed] = useState(false);
  const [owner, setOwner] = useState(() => sessionStorage.getItem(sessionKey) || "");
  const [login, setLogin] = useState(!!owner);
  const setup = useQuery(api.runs.setup, owner ? { owner } : "skip");
  const invalid = setup === "Invalid passphrase";
  const authorized = !!owner && setup !== undefined && !invalid;

  useEffect(() => {
    if (authorized) sessionStorage.setItem(sessionKey, owner);
    if (invalid || !owner) sessionStorage.removeItem(sessionKey);
  }, [authorized, invalid, owner]);

  useEffect(() => {
    if (connected) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), 6000);
    return () => window.clearTimeout(timer);
  }, [connected]);

  return (
    <main>
      <header>
        <span className="brand"><ReceiptText size={25} />Agent Receipt</span>
        {login && <span className={connected ? "online" : "offline"} role="status">
          {connected ? "Live" : delayed ? "Reconnecting…" : "Connecting…"}
        </span>}
        <button className="quiet" onClick={() => { setOwner(""); setLogin(!login); }}>
          {!login && <LockKeyhole size={14} />}{login ? authorized ? "Lock" : "Replay" : "Owner"}
        </button>
      </header>
      {delayed && (
        <p role="alert">
          Can’t reach Convex. Retrying automatically.
          {import.meta.env.DEV && <> Check that <code>npm run backend</code> is running.</>}
          {" "}<button onClick={() => window.location.reload()}>Reload</button>
        </p>
      )}
      {!login ? <Replay connected={connected} />
        : authorized ? <Owner owner={owner} connected={connected} setup={setup} />
        : <form className="task" onSubmit={event => {
          event.preventDefault();
          setOwner(String(new FormData(event.currentTarget).get("owner") ?? ""));
        }}>
          <label htmlFor="owner">Owner passphrase</label>
          <input type="password" name="owner" id="owner" required autoFocus autoComplete="current-password"
            onChange={() => { if (invalid) setOwner(""); }} />
          <div className="controls">
            <small>Stored in this tab until you lock it or close the tab.</small>
            <button disabled={!connected || (!!owner && !invalid)}>Unlock</button>
          </div>
          {invalid && <p role="alert">Invalid passphrase. Check your owner settings and try again.</p>}
        </form>}
    </main>
  );
}

const url = import.meta.env.VITE_CONVEX_URL;
const root = createRoot(document.getElementById("root")!);
root.render(url
  ? <ConvexProvider client={new ConvexReactClient(import.meta.env.DEV ? window.location.origin : url)}><App /></ConvexProvider>
  : <main>Start <code>npm run backend</code>, then restart Vite to load the local Convex URL.</main>);

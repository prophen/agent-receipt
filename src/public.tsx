import { createRoot } from "react-dom/client";
import { recording } from "../lib/recording";
import { Playback } from "./Playback";
import { Sandbox } from "./Sandbox";
import type { SandboxResult } from "../lib/runSandbox";
import "./style.css";

async function read(visitor: string): Promise<SandboxResult> {
  const response = await fetch("/sandbox", { method: "POST", headers: { "X-Sandbox-Visitor": visitor } });
  if (response.status === 429) return { kind: "limited" };
  if (response.ok) {
    const { count } = await response.json();
    if (Number.isInteger(count) && count >= 0 && count <= 10) return { kind: "live", count };
  }
  return { kind: "unavailable" };
}

createRoot(document.getElementById("root")!).render(
  <main>
    <header>
      <span className="brand">Agent Receipt</span>
      <small>Build Break · December 2026</small>
    </header>
    {import.meta.env.MODE === "sandbox"
      ? <Sandbox replay={recording} read={read} />
      : <Playback replay={recording} />}
    <footer>Read-only replay · No messages are sent to Slack.</footer>
  </main>
);

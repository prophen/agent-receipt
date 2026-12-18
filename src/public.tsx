import { createRoot } from "react-dom/client";
import { ReceiptText } from "lucide-react";
import { recording } from "../lib/recording";
import { Playback } from "./Playback";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <main>
    <header>
      <span className="brand"><ReceiptText size={25} />Agent Receipt</span>
      <small>Build Break · December 2026</small>
    </header>
    <Playback replay={recording} />
    <footer>This replay can’t send messages or access Slack.</footer>
  </main>
);

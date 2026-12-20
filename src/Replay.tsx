import { useAction, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Sandbox } from "./Sandbox";

export function Replay() {
  const replay = useQuery(api.replay.get);
  const read = useAction(api.replay.trySandbox);
  if (!replay) return <p className="loading">Loading replay…</p>;
  return <Sandbox replay={replay} read={visitor => read({ visitor })} />;
}

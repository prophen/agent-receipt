import { ConvexError } from "convex/values";

export function isOwner(owner: string) {
  const expected = process.env.RECEIPT_OWNER;
  if (!expected || expected.length < 20 || owner.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= expected.charCodeAt(i) ^ owner.charCodeAt(i);
  }
  return mismatch === 0;
}

export function requireOwner(owner: string) {
  if (!isOwner(owner)) throw new ConvexError("Invalid passphrase");
}

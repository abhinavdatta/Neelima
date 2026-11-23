// Hidden live region that announces newly arriving approval requests exactly
// once (Phase 3Q-4B). Mounted once at the app shell, never inside the card.
//
// Two alternating polite regions: a live region only announces when its content
// *changes*, and two batches can produce identical sentences (say, two writes to
// the same path). Writing the second batch into the other region guarantees a
// change without a timer, a key, or an audible counter. Clearing the region that
// goes idle is silent in the screen readers we target.
//
// The card itself must never be a live region: it would re-announce on every
// Approve/Reject press and every expanded argument block.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../store";
import { approvalAnnouncementText } from "../approvalAnnouncements";
import type { ApprovalAnnouncementInput } from "../approvalAnnouncements";

export function ApprovalAnnouncer() {
  const s = useStore();
  const announced = useRef(new Set<string>());
  // Which of the two regions the next batch is written into.
  const region = useRef<"a" | "b">("a");
  const [slots, setSlots] = useState<{ a: string; b: string }>({ a: "", b: "" });

  const batch: ApprovalAnnouncementInput[] = [];
  for (const call of s.pendingCalls ?? []) {
    batch.push({ key: `call:${call.id}`, tool: call.tool, args: call.args });
  }
  const bridge = (s as { bridgeApproval?: { request_id?: string; tool?: string; args?: unknown } | null }).bridgeApproval;
  if (bridge && bridge.request_id) {
    batch.push({ key: `bridge:${bridge.request_id}`, tool: bridge.tool ?? "tool", args: bridge.args });
  }
  // Only the identities matter for the effect: choices, expansions and unrelated
  // re-renders must not produce another announcement.
  const batchKey = batch.map((item) => item.key).join("|");

  useEffect(() => {
    const fresh = batch.filter((item) => !announced.current.has(item.key));
    if (fresh.length === 0) return;
    for (const item of fresh) announced.current.add(item.key);
    const text = approvalAnnouncementText(fresh);
    const next = region.current === "a" ? "b" : "a";
    region.current = next;
    setSlots(next === "a" ? { a: text, b: "" } : { a: "", b: text });
    // `batch` is rebuilt every render; the identity list is the real trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchKey]);

  return (
    <>
      <div class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-announcer="a">
        {slots.a}
      </div>
      <div class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-announcer="b">
        {slots.b}
      </div>
    </>
  );
}

export default ApprovalAnnouncer;

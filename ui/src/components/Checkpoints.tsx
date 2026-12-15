// Git-backed workspace checkpoints.
//
// Shared by the main rail's projects popover and by the Files Source Control
// panel: one implementation, one restore confirmation, so the two surfaces can
// never drift into different behaviour for the same operation.
import { useEffect, useState } from "preact/hooks";
import { toast } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";

export function Checkpoints({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [list, setList] = useState<any[]>([]);
  const [open, setOpen] = useState(defaultOpen);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);
  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  const refresh = async () => {
    try { setList(await cmd.checkpoints()); } catch { /* workspace git missing */ }
  };

  useEffect(() => { if (open) refresh(); }, [open]);

  return (
    <div class="checkpoints">
      <div class="side-section cp-head">
        <span>Checkpoints</span>
        <button class="ghost icon-button" aria-label={open ? "Collapse checkpoints" : "Expand checkpoints"} onClick={() => setOpen(!open)}><Icon name="chevron" size={16} class={open ? "chevron-open" : ""} /></button>
      </div>
      {open ? (
        <div class="side-list checkpoints">
          {list.length === 0 ? <div class="side-empty">No checkpoints yet</div> : null}
          {list.slice(0, 12).map((c) => (
            <div class="cp-item" key={c.id}>
              <span class="cp-label" title={c.label}>{c.label || c.id}</span>
              <span class="cp-id">{c.id.slice(0, 7)}</span>
              <button class="ghost" title="Restore this snapshot" onClick={async () => {
                try {
                  const preview = await cmd.checkpointRestorePreview(c.id);
                  const skipped = preview.excluded?.length
                    ? `Not captured in this snapshot (generated or ignored): ${preview.excluded.join(", ")}\n\n`
                    : "";
                  const confirmed = await ask(
                    `Restore checkpoint ${c.id.slice(0, 7)}?`,
                    `Files in snapshot: ${preview.checkpoint_files}\n\n` +
                    `Currently tracked files to remove: ${preview.tracked_files_to_remove}\n\n` +
                    skipped +
                    "A backup checkpoint will be created first. New untracked files will be preserved."
                  );
                  if (!confirmed) return;
                  const result = await cmd.checkpointRestore(c.id);
                  toast("success", `Restored ${result.restored_files} files; removed ${result.removed_files}. Backup: ${result.backup_checkpoint.slice(0, 7)}.`);
                  refresh();
                } catch (e) { toast("error", String(e)); }
              }}>restore</button>
            </div>
          ))}
          <button class="project-item add" onClick={async () => {
            try {
              const created = await cmd.checkpointCreate("manual");
              await refresh();
              if (created?.excluded?.length) {
                toast("success", `Snapshot saved. Not captured: ${created.excluded.join(", ")}`);
              }
            } catch (e) { toast("error", String(e)); }
          }}>+ Snapshot now</button>
        </div>
      ) : null}
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          onConfirm={() => {
            confirm.resolve(true);
            return true;
          }}
          onCancel={() => {
            confirm.resolve(false);
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}

export default Checkpoints;

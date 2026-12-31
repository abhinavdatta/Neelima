// AIQ-6 (optional advanced surface): Quality Center.
//
// A read-only overview over the same verification records the in-chat engine
// produces — never a separate lifecycle or task manager. Records are gathered
// from this session's transcript entries (aiq/store.registerFromEntry). A
// persistent, searchable history across past conversations requires the AIQ-6
// backend phase to expose stored records; until then this view says so
// honestly instead of showing an empty table that implies completeness.
import { useEffect, useMemo, useState } from "preact/hooks";
import { Icon } from "../Icon";
import { useStore } from "../../store";
import { statusCounts, statusLabel } from "../../aiq/verification";
import { loadVerificationHistory } from "../../aiq/store";
import type { VerificationStatus } from "../../aiq/types";

const STATUS_CLASS: Record<VerificationStatus, string> = {
  verified: "ok",
  unverified: "unv",
  partial: "part",
  broken: "broken",
  missing: "missing",
  blocked: "blocked",
  inconclusive: "inconcl",
};

export function QualityCenterPane() {
  const s = useStore();
  const [query, setQuery] = useState("");
  useEffect(() => { void loadVerificationHistory(); }, []);
  const counts = useMemo(() => statusCounts(s.aiqRecords), [s.aiqRecords]);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const records = [...s.aiqRecords].sort((a, b) => (b.updated_ms ?? 0) - (a.updated_ms ?? 0));
    if (!q) return records;
    return records.filter((record) =>
      [record.subject, record.requirement ?? "", record.trace ?? "", ...record.findings.map((f) => `${f.subject} ${f.status}`)]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [s.aiqRecords, q]);

  return (
    <div class="aiq-view">
      <div class="aiq-view-head">
        <div>
          <h2>Quality Center</h2>
          <p>Optional advanced view over the same verification records and task state as the in-chat engine — not a separate workflow.</p>
        </div>
        <input
          type="text"
          class="aiq-filter"
          value={query}
          placeholder="Filter requirements, findings, traces…"
          aria-label="Filter verification records"
          onInput={(event: any) => setQuery(event.currentTarget.value)}
        />
      </div>

      {s.aiqRecords.length === 0 ? (
        <div class="aiq-empty">
          <Icon name="info" size={15} />
          <div>
            <b>No verification records yet.</b>
            <p>
              Records appear here when the in-chat Verification Engine (AIQ-6 phase) runs a
              verification in a conversation. This build collects records from the live session's
              transcript; a searchable history across past conversations needs the backend phase to
              expose stored records. Nothing is pre-filled.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div class="aiq-tiles">
            {counts.map(({ status, count }) => (
              <div key={status} class="aiq-tile">
                <div class="aiq-tile-label">{statusLabel(status)}</div>
                <div class={`aiq-tile-value aiq-count-${STATUS_CLASS[status]}`}>{count}</div>
              </div>
            ))}
          </div>
          <div class="aiq-panel">
            <table class="aiq-table">
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Subject</th>
                  <th>State</th>
                  <th>Findings</th>
                  <th>Trace</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((record) => (
                  <tr key={record.id}>
                    <td class="aiq-mono">{record.requirement ?? "—"}</td>
                    <td>{record.subject}</td>
                    <td>
                      <span class={`aiq-status ${record.state === "running" ? "part" : record.state === "failed" ? "broken" : record.state === "cancelled" ? "missing" : "ok"}`}>
                        {record.state}
                      </span>
                    </td>
                    <td>
                      <span class="aiq-finding-chips">
                        {record.findings.map((finding, index) => (
                          <span key={index} class={`aiq-status mini ${STATUS_CLASS[finding.status]}`} title={finding.detail ?? finding.subject}>
                            {finding.status}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td class="aiq-mono">{record.trace ?? "—"}</td>
                    <td class="aiq-mono">{record.updated_ms ? new Date(record.updated_ms).toLocaleTimeString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? <div class="aiq-empty-inline">No record matches “{query}”.</div> : null}
          </div>
        </>
      )}
    </div>
  );
}

export default QualityCenterPane;

// AIQ-5: Usage & billing view.
//
// Data comes exclusively from the backend usage-summary contract
// (aiq/store.loadUsageSummary, feature-detected). When the AIQ-5 backend
// phase has not run yet, this view shows the honest "not connected" state —
// no numbers are estimated or invented on the UI side. When a summary IS
// present, every number carries its source chip (reported / estimated /
// unavailable / subscription / local) and its pricing version.
import { useEffect, useState } from "preact/hooks";
import { Icon } from "../Icon";
import { useStore } from "../../store";
import { loadUsageSummary } from "../../aiq/store";
import {
  budgetState,
  compactTokens,
  SOURCE_CHIP_LABELS,
  type BudgetState,
} from "../../aiq/usage";
import type { UsageSource, UsageSummary } from "../../aiq/types";

const SOURCE_CLASS: Record<UsageSource, string> = {
  reported: "ok",
  estimated: "unv",
  unavailable: "missing",
  subscription: "missing",
  local: "ok",
};

function fmtMoney(value: number | null | undefined, currency: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${currency === "USD" ? "$" : `${currency} `}${value < 1 ? value.toFixed(4) : value.toFixed(2)}`;
}

function UsageTile({ label, value, source }: { label: string; value: string; source: string }) {
  return (
    <div class="aiq-tile">
      <div class="aiq-tile-label">{label}</div>
      <div class="aiq-tile-value">{value}</div>
      <div class="aiq-tile-source">{source}</div>
    </div>
  );
}

export function UsagePane() {
  const s = useStore();
  const [period, setPeriod] = useState<"day" | "month">("month");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    void loadUsageSummary(period).finally(() => setLoading(false));
  }, [period]);

  const summary: UsageSummary | null = s.usageSummary;
  const budget: BudgetState = budgetState(summary?.estimated_cost ?? null, summary?.budget?.soft ?? null);
  const maxDaily = summary?.daily?.length
    ? Math.max(...summary.daily.map((point) => point.cost ?? 0), 0.0001)
    : 1;

  return (
    <div class="aiq-view">
      <div class="aiq-view-head">
        <div>
          <h2>Usage &amp; billing</h2>
          <p>Every number shows its source. Estimates are never presented as billing data; a subscription never implies per-request cost.</p>
        </div>
        <div class="aiq-period" role="group" aria-label="Usage period">
          <button type="button" class={`aiq-period-btn${period === "day" ? " on" : ""}`} aria-pressed={period === "day"} onClick={() => setPeriod("day")}>Today</button>
          <button type="button" class={`aiq-period-btn${period === "month" ? " on" : ""}`} aria-pressed={period === "month"} onClick={() => setPeriod("month")}>This month</button>
        </div>
      </div>

      {loading && !summary ? (
        <div class="aiq-empty"><Icon name="clock" size={15} /> Loading usage…</div>
      ) : !summary ? (
        <div class="aiq-empty">
          <Icon name="info" size={15} />
          <div>
            <b>Usage data is not connected yet.</b>
            <p>
              Token and cost accounting is the AIQ-5 backend phase — this build's Rust core does not
              expose a usage summary command, so there is nothing to show. Nothing is estimated or
              invented here; when the phase lands, provider-reported values, local estimates and
              genuinely unavailable values each appear with their own label.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div class="aiq-tiles">
            <UsageTile label="Requests" value={String(summary.requests)} source="deduped retries" />
            <UsageTile label="Tokens in" value={compactTokens(summary.tokens_in)} source={summary.tokens_in == null ? "unavailable" : "mixed sources"} />
            <UsageTile label="Tokens out" value={compactTokens(summary.tokens_out)} source={summary.tokens_out == null ? "unavailable" : "mixed sources"} />
            <UsageTile label="Cached" value={compactTokens(summary.cached)} source={summary.cached == null ? "unavailable" : "as reported"} />
            <UsageTile label="Reasoning" value={compactTokens(summary.reasoning)} source={summary.reasoning == null ? "unavailable" : "as reported"} />
            <UsageTile label="Cost" value={fmtMoney(summary.estimated_cost, summary.currency)} source={summary.estimated_cost == null ? "unavailable" : "estimated — list pricing"} />
          </div>

          {summary.budget?.soft ? (
            <div class="aiq-budget">
              <div class="aiq-budget-head">
                <span>Soft budget</span>
                <span class="aiq-mono">{fmtMoney(summary.estimated_cost, summary.budget.currency)} of {fmtMoney(summary.budget.soft, summary.budget.currency)}{budget.fraction != null ? ` · ${Math.round(budget.fraction * 100)}%` : ""}</span>
              </div>
              <div class="aiq-budget-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={budget.fraction != null ? Math.round(budget.fraction * 100) : 0}>
                <i style={{ width: budget.fraction != null ? `${Math.round(budget.fraction * 100)}%` : "0%" }} class={budget.over ? "over" : budget.at80 ? "warn" : ""} />
              </div>
              {budget.at40 || budget.at80 || budget.over ? (
                <p class="aiq-budget-note">
                  {budget.over
                    ? "Over the soft budget — Neelima does not stop your work, this is an in-app notice only."
                    : budget.at80
                      ? "80% budget threshold reached. Alerts are in-app only; thresholds are user-set."
                      : "40% budget threshold reached. Alerts are in-app only; thresholds are user-set."}
                </p>
              ) : null}
            </div>
          ) : null}

          {summary.daily && summary.daily.length ? (
            <div class="aiq-panel">
              <h3>Estimated cost — last {summary.daily.length} days ({summary.currency})</h3>
              <div class="aiq-bars" aria-hidden="true">
                {summary.daily.map((point) => (
                  <div
                    key={point.day}
                    class={`aiq-bar${point.source === "estimated" ? " est" : ""}`}
                    style={{ height: `${Math.max(((point.cost ?? 0) / maxDaily) * 100, 2)}%` }}
                    title={`${point.day}: ${fmtMoney(point.cost, summary.currency)} (${SOURCE_CHIP_LABELS[point.source]})`}
                  />
                ))}
              </div>
              <div class="aiq-bars-x">
                {summary.daily.map((point) => <span key={point.day}>{point.day.slice(8)}</span>)}
              </div>
            </div>
          ) : null}

          <div class="aiq-panel">
            <h3>By provider and model</h3>
            {summary.rows.length ? (
              <table class="aiq-table">
                <thead>
                  <tr>
                    <th>Provider · Model</th>
                    <th>Requests</th>
                    <th>Tokens (in / out / cached / reasoning)</th>
                    <th>Cost</th>
                    <th>Source</th>
                    <th>Pricing</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((row, index) => (
                    <tr key={`${row.provider}-${row.model}-${index}`}>
                      <td>{row.provider} · {row.model}</td>
                      <td class="aiq-mono">{row.requests}</td>
                      <td class="aiq-mono">{compactTokens(row.tokens_in)} / {compactTokens(row.tokens_out)} / {compactTokens(row.cached)} / {compactTokens(row.reasoning)}</td>
                      <td class="aiq-mono">{fmtMoney(row.cost, row.currency ?? summary.currency)}</td>
                      <td><span class={`aiq-status ${SOURCE_CLASS[row.source]}`}>{SOURCE_CHIP_LABELS[row.source]}</span></td>
                      <td class="aiq-mono">
                        {row.pricing
                          ? `${row.pricing.input_per_m != null ? `$${row.pricing.input_per_m}` : "—"}/${row.pricing.output_per_m != null ? `$${row.pricing.output_per_m}` : "—"} per 1M${row.pricing.version ? ` · ${row.pricing.version}` : ""}`
                          : row.note ?? "usage not exposed by provider"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div class="aiq-empty-inline">No usage rows in this period.</div>
            )}
            <p class="aiq-fine">
              Retried requests are counted once (deduped by request id). Pricing versions are kept
              with their effective dates so a value can always be traced to its source. Browser-based
              usage appears only when the provider exposes it through permitted means — otherwise it
              is a clearly labelled estimate or "unavailable".
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default UsagePane;

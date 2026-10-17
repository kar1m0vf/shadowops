import { useEffect, useState } from "react";
import {
  getAudit,
  reconcileReplay,
  type AuditEvent,
  type PolicyDecision,
} from "../api/chat";
import { type ReplayRecord, replaySchema } from "../api/contracts";
import { parseContract } from "../api/workflows";
import { ErrorNotice, Loading, Panel, timeLabel } from "./ui";

export function RiskBadge({
  risk,
  decision,
}: {
  risk: string;
  decision?: string;
}) {
  return (
    <span
      className={`badge risk-${risk}`}
      aria-label={`Risk ${risk}${decision ? `, ${decision}` : ""}`}
    >
      {risk}
      {decision ? ` · ${decision.replaceAll("_", " ")}` : ""}
    </span>
  );
}
export function StatusBadge({ record }: { record: ReplayRecord }) {
  const state =
    record.stop_requested && record.status === "failed"
      ? "stopped"
      : record.stop_requested &&
          ["pending", "running", "paused"].includes(record.status)
        ? "stopping"
        : record.reconciliation_required
          ? "blocked"
          : record.status;
  return <span className={`badge status-${state}`}>{state}</span>;
}
export function SafetyDecision({ decision }: { decision: PolicyDecision }) {
  return (
    <p>
      <RiskBadge risk={decision.risk.level} decision={decision.decision} />{" "}
      {decision.reason.replaceAll("_", " ")}. Approval:{" "}
      {decision.approval.kind.replaceAll("_", " ")}.
    </p>
  );
}
export function SafetyTimeline({
  record,
  onReconciled,
}: {
  record: ReplayRecord;
  onReconciled?: (record: ReplayRecord) => void;
}) {
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const [observed, setObserved] = useState<"performed" | "not_performed">(
    "not_performed",
  );
  const [busy, setBusy] = useState(false);
  const [after, setAfter] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setAfter(0);
    setReviewed(false);
  }, [record.id]);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setError(null);
    setLoading(true);
    getAudit(record.id, after, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRows(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : "Audit unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [record.id, record.status, record.current_step, refresh, after]);
  return (
    <Panel
      title="Independent safety audit"
      subtitle="Persistent local journal; not tamper-proof enterprise auditing"
    >
      <div className="panel-body">
        <p>
          <StatusBadge record={record} /> · Actual replay record · Outcome{" "}
          {record.outcome_verified ? "human verified" : "not verified"}
          {record.browser_started === false ? " · Browser not launched" : ""}
        </p>
        {record.skill_version && (
          <p className="small muted">
            Skill identity (SHA-256): <code>{record.skill_version}</code>
          </p>
        )}
        {record.reconciliation_required && (
          <div className="approval-box">
            <strong>Unknown external result — retry blocked</strong>
            <p>
              Inspect actual application state before starting this skill again.
              A stopped or failed click may already have changed it.
              Reconciliation does not confirm business success or resume
              execution.
            </p>
            <label>
              Observed side effect
              <select
                value={observed}
                onChange={(event) =>
                  setObserved(
                    event.target.value as "performed" | "not_performed",
                  )
                }
              >
                <option value="not_performed">
                  Not performed, independently inspected
                </option>
                <option value="performed">
                  Performed, independently inspected
                </option>
              </select>
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I independently inspected the actual application and reconciled
              its state.
            </label>
            <button
              className="button secondary"
              disabled={!reviewed || busy || !onReconciled}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const data = parseContract(
                    replaySchema,
                    await reconcileReplay(record.id, observed, reviewed),
                  );
                  onReconciled?.(data);
                  setReviewed(false);
                  setRefresh((value) => value + 1);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Reconciliation failed.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save reconciliation
            </button>
          </div>
        )}
        {error && <ErrorNotice message={error} />}
        {loading && <Loading>Loading persistent safety decisions…</Loading>}
        <div className="button-row">
          <button
            className="button secondary"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Refresh safety audit
          </button>
          {after > 0 && (
            <button className="button secondary" onClick={() => setAfter(0)}>
              First audit page
            </button>
          )}
          {rows.length === 100 && (
            <button
              className="button secondary"
              onClick={() => setAfter(rows[rows.length - 1].sequence)}
            >
              Next 100 audit records
            </button>
          )}
        </div>
        <ol className="replay-timeline">
          {rows.map((row) => (
            <li className="review-card" key={row.sequence}>
              <div className="review-card-heading">
                <strong>
                  #{row.sequence} · {row.action} · step {row.step ?? "control"}
                </strong>
                <RiskBadge risk={row.risk} decision={row.decision} />
                <span className={`badge status-${row.status}`}>
                  {row.status}
                </span>
              </div>
              <p>{row.reason.replaceAll("_", " ")}</p>
              <span className="small muted">
                Approval: {row.approval_state} · Verification:{" "}
                {row.verification} · {timeLabel(row.timestamp)}
              </span>
            </li>
          ))}
        </ol>
        {!rows.length && !error && !loading && (
          <p>
            No v0.2 safety audit events were recorded for this execution.
            Historical execution evidence remains in the original timeline.
          </p>
        )}
      </div>
    </Panel>
  );
}

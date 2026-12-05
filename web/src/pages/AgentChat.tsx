import { useEffect, useState } from "react";
import { MessageSquare, RefreshCw, Square } from "lucide-react";
import { ApiError } from "../api/client";
import {
  getCatalog,
  getModelStatus,
  sendChat,
  type Catalog,
  type ModelStatus,
  type ChatResponse,
  decisionSchema,
} from "../api/chat";
import { retrieveSkill, retrieveReplay, stopReplay } from "../api/workflows";
import {
  type SavedSkill,
  type ReplayRecord,
  type ReplayInput,
} from "../api/contracts";
import { SkillReview } from "../components/SkillReview";
import {
  SafetyTimeline,
  StatusBadge,
  SafetyDecision,
} from "../components/Safety";
import {
  Panel,
  Loading,
  ErrorNotice,
  JsonView,
  timeLabel,
} from "../components/ui";

type Turn = { question: string; response?: ChatResponse; error?: string };
export function AgentChat({
  onOpenReplay,
  onOpenRecording,
  onOpenSkill,
}: {
  onOpenReplay: (id: string) => void;
  onOpenRecording: (id: string) => void;
  onOpenSkill: (skill: SavedSkill) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [model, setModel] = useState<ModelStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [skillId, setSkillId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [replayId, setReplayId] = useState("");
  const [skill, setSkill] = useState<SavedSkill | null>(null);
  const [record, setRecord] = useState<ReplayRecord | null>(null);
  const [parameters, setParameters] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [includePreflight, setIncludePreflight] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    Promise.all([
      getCatalog(controller.signal),
      getModelStatus(controller.signal),
    ])
      .then(([data, status]) => {
        if (!controller.signal.aborted) {
          setCatalog(data);
          setModel(status);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Backend unavailable.");
          setModel(null);
        }
      });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    let active = true;
    setSkill(null);
    setParameters({});
    setIncludePreflight(false);
    setContextError(null);
    if (skillId)
      retrieveSkill(skillId)
        .then((data) => {
          if (active) setSkill(data);
        })
        .catch((err) => {
          if (active)
            setContextError(
              err instanceof Error ? err.message : "Skill unavailable.",
            );
        });
    return () => {
      active = false;
    };
  }, [skillId]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setRecord(null);
    setNotice(null);
    async function poll() {
      if (!replayId) return;
      try {
        const data = await retrieveReplay(replayId, controller.signal);
        if (controller.signal.aborted) return;
        setRecord(data);
        setContextError(null);
        if (["pending", "running", "paused"].includes(data.status))
          timer = setTimeout(() => void poll(), 2500);
      } catch (err) {
        if (!controller.signal.aborted) {
          setContextError(
            err instanceof Error ? err.message : "Replay unavailable.",
          );
          setRecord(null);
        }
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [replayId, refresh]);
  async function submit() {
    if (busy || !message.trim()) return;
    const question = message.trim();
    setBusy(true);
    setMessage("");
    setTurns((items) => [...items, { question }].slice(-20));
    try {
      const preflight: ReplayInput | undefined =
        includePreflight && skill
          ? {
              skill_id: skill.id,
              parameters,
              context_selection: null,
              step_contexts: {},
              approved_steps: [],
            }
          : undefined;
      const response = await sendChat(question, {
        ...(skillId ? { skill_id: skillId } : {}),
        ...(sessionId ? { session_id: sessionId } : {}),
        ...(replayId ? { replay_id: replayId } : {}),
        ...(preflight ? { preflight } : {}),
      });
      setTurns((items) =>
        items.map((item, index) =>
          index === items.length - 1 ? { ...item, response } : item,
        ),
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === null || err.status >= 500)
      ) {
        setModel((previous) =>
          previous
            ? {
                ...previous,
                ai: err.status === 502 ? "configured" : "unavailable",
                detail: err.message,
              }
            : null,
        );
      }
      setTurns((items) =>
        items.map((item, index) =>
          index === items.length - 1
            ? {
                ...item,
                error: err instanceof Error ? err.message : "AI unavailable.",
              }
            : item,
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const live =
    record &&
    ["pending", "running", "paused"].includes(record.status) &&
    !record.stop_requested;
  return (
    <div className="feature-stack agent-chat">
      <Panel
        title="Real local AI, independent controls"
        subtitle="AI interprets your request. Trusted backend services supply facts; the model cannot authorize execution."
      >
        <div className="panel-body">
          <div className="review-card-heading">
            <MessageSquare size={21} />
            <span
              className={`badge ${model?.ai === "ready" ? "status-completed" : "status-paused"}`}
            >
              {model?.ai === "ready"
                ? "Model listed"
                : model
                  ? `AI ${model.ai}`
                  : "AI connection unknown"}
            </span>
            <span>{model?.model ?? "No configured model"}</span>
            <span className="badge">
              {model?.location === "remote"
                ? "Configured remote provider"
                : "Local workspace"}
            </span>
            <button
              className="button secondary"
              onClick={() => setRefresh((value) => value + 1)}
            >
              <RefreshCw size={15} />
              Refresh workspace
            </button>
          </div>
          <p>
            {model?.detail ??
              "Connect the local FastAPI backend. Read-only workspace controls do not require an AI response."}
          </p>
          <p className="small muted">
            No conversation is saved by ShadowOps. Only your current message and
            selection flags go to the configured provider. Do not enter secrets.
            This is distinct from the public simulated demo.
          </p>
          {error && (
            <ErrorNotice
              title="Workspace connection or data unavailable"
              message={error}
            />
          )}
        </div>
      </Panel>
      <div className="two-column">
        <Panel
          title="Agent Chat"
          subtitle="Model-selected intent · server-grounded facts · no autonomous actions"
        >
          <div className="panel-body">
            <div
              className="chat-transcript"
              role="log"
              aria-label="Chat conversation"
              aria-live="polite"
            >
              {!turns.length && (
                <p>
                  Ask “What can ShadowOps do?”, “Explain my selected skill”,
                  “Why is this replay paused?” or “Prepare preflight”. Select
                  actual records in Workspace context.
                </p>
              )}
              {turns.map((turn, index) => (
                <article className="chat-turn" key={index}>
                  <h3>You</h3>
                  <p>{turn.question}</p>
                  {turn.error && (
                    <ErrorNotice
                      title="No AI operation completed"
                      message={turn.error}
                    />
                  )}{" "}
                  {turn.response && (
                    <>
                      <h3>
                        AI interpretation:{" "}
                        {turn.response.intent.replaceAll("_", " ")}
                      </h3>
                      <span className="badge">
                        Real provider request · {turn.response.model}
                      </span>
                      <p>{turn.response.summary}</p>
                      <p className="small muted">
                        Backend facts below; no browser action executed by chat.
                      </p>
                      {decisionSchema.safeParse(turn.response.facts.safety)
                        .success && (
                        <SafetyDecision
                          decision={decisionSchema.parse(
                            turn.response.facts.safety,
                          )}
                        />
                      )}
                      <details open={turn.response.intent === "preflight"}>
                        <summary>Inspect backend facts and evidence</summary>
                        <JsonView value={turn.response.facts} />
                      </details>
                      {turn.response.control === "stop_proposal" && (
                        <p className="connection-banner">
                          Stop is proposed only. Use the separate Stop selected
                          replay button in Workspace context.
                        </p>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
            {busy && (
              <Loading>
                Waiting for the configured model…
              </Loading>
            )}
            <form
              className="chat-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <label htmlFor="agent-message">Message to configured AI</label>
              <textarea
                id="agent-message"
                rows={3}
                maxLength={2000}
                value={message}
                disabled={busy}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="What is the selected replay doing?"
              />
              <div className="button-row">
                <button
                  className="button primary"
                  disabled={busy || !message.trim()}
                >
                  Send to AI
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || !turns.length}
                  onClick={() => setTurns([])}
                >
                  Clear conversation
                </button>
              </div>
            </form>
          </div>
        </Panel>
        <Panel
          title="Workspace context"
          subtitle="Explicit selection; no model-generated IDs or parameter values"
        >
          <div className="panel-body replay-inputs">
            <label>
              Confirmed skill
              <select
                aria-label="Selected confirmed skill"
                disabled={busy}
                value={skillId}
                onChange={(event) => setSkillId(event.target.value)}
              >
                <option value="">Select a confirmed skill</option>
                {catalog?.skills.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Recording
              <select
                aria-label="Selected recording"
                disabled={busy}
                value={sessionId}
                onChange={(event) => setSessionId(event.target.value)}
              >
                <option value="">Select a recording</option>
                {catalog?.recordings.map((item) => (
                  <option key={item.session_id} value={item.session_id}>
                    {item.session_id} · {item.event_count} events
                  </option>
                ))}
              </select>
            </label>
            {sessionId && (
              <button
                className="button secondary"
                onClick={() => onOpenRecording(sessionId)}
              >
                Open selected recording
              </button>
            )}
            <label>
              Replay
              <select
                aria-label="Selected replay"
                disabled={busy}
                value={replayId}
                onChange={(event) => setReplayId(event.target.value)}
              >
                <option value="">Select a replay</option>
                {catalog?.replays.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.status} · {item.id}
                  </option>
                ))}
              </select>
            </label>
            {!catalog?.replays.length && <p>No saved replay is available.</p>}
            {!replayId && (
              <p className="small muted">
                No replay selected. Chat does not assume an active execution.
              </p>
            )}
            {contextError && <ErrorNotice message={contextError} />}{" "}
            {record && (
              <>
                <div className="review-card-heading">
                  <StatusBadge record={record} />
                  <span>Step {record.current_step ?? "not reported"}</span>
                  <span className="badge">Actual replay record</span>
                  {record.browser_started === false && (
                    <span className="badge">Browser not launched</span>
                  )}
                </div>
                <p className="small muted">
                  Saved execution: {timeLabel(record.created_at)}
                </p>
                <p>
                  Outcome:{" "}
                  <strong>
                    {record.outcome_verified
                      ? "human verified"
                      : "not verified"}
                  </strong>
                </p>
                {record.pause_reason && (
                  <p className="connection-banner">{record.pause_reason}</p>
                )}
                {record.error && (
                  <ErrorNotice
                    title="Execution did not complete"
                    message={record.error}
                  />
                )}
                <button
                  className="button secondary"
                  onClick={() => onOpenReplay(record.id)}
                >
                  Open replay, evidence and approval controls
                </button>
                {live && (
                  <button
                    className="button danger"
                    disabled={stopping}
                    onClick={async () => {
                      setStopping(true);
                      setNotice(null);
                      try {
                        await stopReplay(record.id);
                        setNotice(
                          "Stop request accepted. An in-flight action may already have completed; inspect actual status and reconcile unknown results.",
                        );
                        setRefresh((value) => value + 1);
                      } catch (err) {
                        setContextError(
                          err instanceof Error
                            ? err.message
                            : "Stop failed. Inspect actual replay status before retrying.",
                        );
                      } finally {
                        setStopping(false);
                      }
                    }}
                  >
                    <Square size={15} />
                    Stop selected replay
                  </button>
                )}
              </>
            )}
            {notice && (
              <p className="connection-banner" role="status">
                {notice}
              </p>
            )}
            {skill && (
              <>
                <h3>{skill.skill.name}</h3>
                <span className="badge status-completed">
                  Human-confirmed skill · not an execution
                </span>
                <button
                  className="button secondary"
                  onClick={() => onOpenSkill(skill)}
                >
                  Open existing workflow controls
                </button>
                <fieldset className="review-fields" disabled={busy}>
                  <legend>Explicit preflight parameters</legend>
                  {skill.skill.variables.map((variable) => (
                    <label key={variable.name}>
                      {variable.name}
                      <input
                        aria-label={`Chat parameter ${variable.name}`}
                        maxLength={4096}
                        value={parameters[variable.name] ?? ""}
                        onChange={(event) =>
                          setParameters((values) => ({
                            ...values,
                            [variable.name]: event.target.value,
                          }))
                        }
                      />
                      <span className="small muted">
                        Human input required. Recorded examples are not
                        prefilled.
                      </span>
                    </label>
                  ))}
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={includePreflight}
                      onChange={(event) =>
                        setIncludePreflight(event.target.checked)
                      }
                    />
                    Include these explicit parameters for read-only preflight
                  </label>
                </fieldset>
                <details>
                  <summary>Inspect selected confirmed workflow</summary>
                  <SkillReview skill={skill.skill} readOnly />
                </details>
              </>
            )}
          </div>
        </Panel>
      </div>
      {record && <SafetyTimeline record={record} onReconciled={setRecord} />}
    </div>
  );
}

import { z } from "zod";
import { requestJson, validateSessionId } from "./client";
import { parseContract } from "./workflows";
import { replayInputSchema, type ReplayInput } from "./contracts";

export const riskSchema = z.enum(["R0", "R1", "R2", "R3", "R4"]);
export const decisionSchema = z.object({
  action: z.string(),
  risk: z.object({ level: riskSchema, reason: z.string() }),
  decision: z.enum(["allow", "deny", "require_approval"]),
  reason: z.string(),
  approval: z.object({
    kind: z.enum([
      "none",
      "explicit_click",
      "verification",
      "human_control",
      "prohibited",
    ]),
    satisfied: z.boolean(),
  }),
  policy_id: z.string(),
});
export const auditSchema = z.object({
  sequence: z.number().int().positive(),
  timestamp: z.string(),
  execution_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  skill_version: z.string().nullable(),
  step: z.number().nullable(),
  action: z.string(),
  risk: riskSchema,
  decision: z.enum(["allow", "deny", "require_approval"]),
  approval_state: z.enum([
    "not_required",
    "required",
    "satisfied",
    "prohibited",
  ]),
  status: z.enum([
    "authorized",
    "rejected",
    "waiting",
    "succeeded",
    "failed",
    "unknown",
    "cancelled",
    "reconciled",
  ]),
  verification: z.enum(["not_verified", "verified", "unknown"]),
  reason: z.string(),
  policy_id: z.string(),
});
export type AuditEvent = z.infer<typeof auditSchema>;
export type PolicyDecision = z.infer<typeof decisionSchema>;
export const modelStatusSchema = z.object({
  backend: z.literal("ok"),
  ai: z.enum(["ready", "configured", "unavailable"]),
  model: z.string().nullable(),
  location: z.enum(["local", "remote", "unknown", "test_provider"]),
  detail: z.string(),
});
export type ModelStatus = z.infer<typeof modelStatusSchema>;
export const catalogSchema = z.object({
  recordings: z.array(
    z.object({ session_id: z.string(), event_count: z.number().int() }),
  ),
  skills: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      status: z.literal("confirmed"),
      steps: z.number().int(),
    }),
  ),
  replays: z.array(
    z.object({
      id: z.string(),
      skill_id: z.string(),
      status: z.enum(["pending", "running", "paused", "failed", "completed"]),
      current_step: z.number().nullable(),
      outcome_verified: z.boolean(),
    }),
  ),
});
export type Catalog = z.infer<typeof catalogSchema>;
const contextSchema = z.strictObject({
  skill_id: z.string().optional(),
  session_id: z.string().optional(),
  replay_id: z.string().optional(),
  preflight: replayInputSchema.optional(),
});
export const chatRequestSchema = z.strictObject({
  message: z.string().trim().min(1).max(2000),
  context: contextSchema,
});
export const chatResponseSchema = z.strictObject({
  inference: z.literal("real_provider"),
  model: z.string(),
  intent: z.enum([
    "capabilities",
    "lifecycle",
    "status",
    "recordings",
    "skills",
    "explain_skill",
    "replay_status",
    "evidence",
    "preflight",
    "propose_workflow",
    "request_stop",
    "unsupported",
  ]),
  summary: z.string(),
  facts: z.record(z.string(), z.unknown()),
  control: z.enum(["none", "review_replay", "stop_proposal"]),
  execution_claim: z.literal("no_action_executed"),
  privacy: z.literal("conversation_not_persisted"),
});
export type ChatResponse = z.infer<typeof chatResponseSchema>;
export async function getModelStatus(signal?: AbortSignal) {
  return parseContract(
    modelStatusSchema,
    await requestJson("/api/chat/status", { signal }),
  );
}
export async function getCatalog(signal?: AbortSignal) {
  return parseContract(
    catalogSchema,
    await requestJson("/api/chat/context", { signal }),
  );
}
export async function sendChat(
  message: string,
  context: {
    skill_id?: string;
    session_id?: string;
    replay_id?: string;
    preflight?: ReplayInput;
  },
  signal?: AbortSignal,
) {
  const input = parseContract(chatRequestSchema, { message, context });
  return parseContract(
    chatResponseSchema,
    await requestJson(
      "/api/chat/messages",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal,
      },
      140_000, // Allow local Ollama to load the model and the backend to respond.
    ),
  );
}
export async function getAudit(
  executionId: string,
  after = 0,
  signal?: AbortSignal,
) {
  const id = validateSessionId(executionId);
  const rows = parseContract(
    z.array(auditSchema),
    await requestJson(
      `/api/safety/audit?execution_id=${encodeURIComponent(id)}&after=${after}&limit=100`,
      { signal },
    ),
  );
  if (rows.some((row) => row.execution_id !== id || row.sequence <= after))
    throw new Error("Audit response does not match the selected execution.");
  return rows;
}
export async function reconcileReplay(
  id: string,
  observed: "performed" | "not_performed",
  confirmed: boolean,
) {
  if (!confirmed)
    throw new Error(
      "Inspect the actual application state before reconciliation.",
    );
  return requestJson(
    `/api/replays/${encodeURIComponent(validateSessionId(id))}/reconcile`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmed: true, observed_result: observed }),
    },
  );
}

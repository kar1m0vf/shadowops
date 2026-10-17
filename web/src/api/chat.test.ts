import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chatRequestSchema,
  chatResponseSchema,
  sendChat,
  getAudit,
  reconcileReplay,
} from "./chat";

test("chat cannot submit approval, model risk, tools or generated code", () => {
  assert.equal(
    chatRequestSchema.safeParse({
      message: "hello",
      context: {},
      approved: true,
    }).success,
    false,
  );
  assert.equal(
    chatRequestSchema.safeParse({ message: "hello", context: { risk: "R0" } })
      .success,
    false,
  );
  assert.equal(
    chatResponseSchema.safeParse({
      inference: "mock",
      intent: "completed",
      summary: "Done",
      facts: {},
    }).success,
    false,
  );
});
test("chat response cannot claim browser execution or verified success", () => {
  const base = {
    inference: "real_provider",
    model: "test-only-fixture",
    intent: "status",
    summary: "Backend facts",
    facts: {},
    control: "none",
    execution_claim: "no_action_executed",
    privacy: "conversation_not_persisted",
  };
  assert.equal(chatResponseSchema.safeParse(base).success, true);
  assert.equal(
    chatResponseSchema.safeParse({ ...base, execution_claim: "task_completed" })
      .success,
    false,
  );
  assert.equal(
    chatResponseSchema.safeParse({ ...base, control: "approve" }).success,
    false,
  );
});
test("real chat transport sends only explicit selection and preserves unavailable errors", async () => {
  const original = globalThis.fetch;
  let body: unknown;
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({ detail: "AI unavailable: configured model missing." }),
      { status: 503 },
    );
  };
  try {
    await assert.rejects(
      () => sendChat("Explain the workflow", { skill_id: "skill-test" }),
      /AI unavailable/,
    );
    assert.deepEqual(body, {
      message: "Explain the workflow",
      context: { skill_id: "skill-test" },
    });
  } finally {
    globalThis.fetch = original;
  }
});
test("audit response must belong to the selected replay and preserve order", async () => {
  const original = globalThis.fetch;
  const row = {
    sequence: 1,
    timestamp: "2026-10-17T12:00:00Z",
    execution_id: "wrong-replay",
    skill_id: null,
    skill_version: null,
    step: 1,
    action: "click",
    risk: "R3",
    decision: "require_approval",
    approval_state: "required",
    status: "waiting",
    verification: "not_verified",
    reason: "independent_approval_required",
    policy_id: "local-single-operator-v1",
  };
  globalThis.fetch = async () =>
    new Response(JSON.stringify([row]), { status: 200 });
  try {
    await assert.rejects(() => getAudit("replay-test"), /does not match/);
  } finally {
    globalThis.fetch = original;
  }
});
test("reconciliation requires explicit human confirmation before network mutation", async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("{}");
  };
  try {
    await assert.rejects(
      () => reconcileReplay("replay-test", "not_performed", false),
      /Inspect/,
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

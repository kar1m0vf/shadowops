import assert from "node:assert/strict";
import { test } from "node:test";
import { handleDemoChat } from "../../api/demo-chat.js";
import type { DemoChatContext } from "./demo-chat-protocol.js";

const site = "https://shadowbank.example";
const context: DemoChatContext = { requestIds: ["REQ-1002"], fields: ["amount"] };

function chat(body: string, origin = site) {
  return new Request(site + "/api/demo-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin },
    body,
  });
}

test("carries structured payment context through an uncached follow-up", async () => {
  const answer = { reply: "Платёж на $48.50.", context };
  const response = await handleDemoChat(
    chat(JSON.stringify({ message: " А сколько? ", context })),
    async (message, priorContext) => {
      assert.equal(message, "А сколько?");
      assert.deepEqual(priorContext, context);
      return answer;
    },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), answer);
});

test("rejects cross-origin, invalid and sensitive input before inference", async () => {
  const unexpected = async () => assert.fail("Invalid input reached inference.");
  const foreign = await handleDemoChat(chat('{"message":"How does this work?"}', "https://other.example"), unexpected);
  const broken = await handleDemoChat(chat("{"), unexpected);
  const tooLong = await handleDemoChat(chat(JSON.stringify({ message: "ø".repeat(5000) })), unexpected);
  const personal = await handleDemoChat(chat('{"message":"Contact person@example.test"}'), unexpected);
  const invalidContext = await handleDemoChat(chat(JSON.stringify({
    message: "А сколько?",
    context: { ...context, fields: ["secret"] },
  })), unexpected);
  assert.deepEqual([foreign.status, broken.status, tooLong.status, personal.status, invalidContext.status], [403, 400, 413, 400, 400]);
});

test("reports inference failure and lets a later request proceed", async (t) => {
  t.mock.method(console, "warn", () => {});
  const input = JSON.stringify({ message: "Как работает демо?" });
  const result = await handleDemoChat(chat(input), async () => { throw new Error("Model unavailable"); });
  assert.equal(result.status, 503);
  assert.match((await result.json()).error, /временно недоступен/);
  assert.equal((await handleDemoChat(chat(input), async () => ({ reply: "Ответ.", context }))).status, 200);
});

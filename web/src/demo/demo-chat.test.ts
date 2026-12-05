import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { POST } from "../../api/demo-chat";

const site = "https://shadowbank.example";
const modelId = "nvidia/nemotron-3.5-lightning-free";

function chat(body: string, origin = site) {
  return new Request(`${site}/api/demo-chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin },
    body,
  });
}

function withToken(t: TestContext) {
  const before = process.env.VERCEL_OIDC_TOKEN;
  process.env.VERCEL_OIDC_TOKEN = "test-oidc-token";
  t.after(() => {
    if (before === undefined) delete process.env.VERCEL_OIDC_TOKEN;
    else process.env.VERCEL_OIDC_TOKEN = before;
  });
}

test("answers through the cloud model after verifying public zero prices", async (t) => {
  withToken(t);
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push(url);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-oidc-token");
    if (url.endsWith(`/models/${modelId}`)) {
      return Response.json({ id: modelId, pricing: { input: "0", output: "0" } });
    }
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, modelId);
    assert.match(body.messages[0].content, /Sam Rivera.*USD|Sam Rivera.*\$48\.50/);
    assert.deepEqual(body.messages[1], { role: "user", content: "Какой платёж у Сэма?" });
    assert.ok(!("tools" in body));
    return Response.json({ choices: [{ message: { content: "Платёж на $48.50." } }] });
  });

  const response = await POST(chat(JSON.stringify({ message: "Какой платёж у Сэма?" })));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { reply: "Платёж на $48.50." });
  assert.deepEqual(calls, [
    `https://ai-gateway.vercel.sh/v1/models/${modelId}`,
    "https://ai-gateway.vercel.sh/v1/chat/completions",
  ]);
});

test("never sends prompts if the model gains a nonzero price", async (t) => {
  withToken(t);
  const upstream = t.mock.method(globalThis, "fetch", async () => (
    Response.json({ id: modelId, pricing: { input: "0", output: "0.001" } })
  ));
  const response = await POST(chat(JSON.stringify({ message: "Как работает демо?" })));
  assert.equal(response.status, 503);
  assert.equal(upstream.mock.callCount(), 1);
});

test("reports exhausted free quota without retrying or falling back", async (t) => {
  withToken(t);
  const upstream = t.mock.method(globalThis, "fetch", async (url: string) => (
    url.includes("/models/")
      ? Response.json({ id: modelId, pricing: { input: 0, output: 0 } })
      : new Response(null, { status: 402 })
  ));
  const response = await POST(chat(JSON.stringify({ message: "Как работает демо?" })));
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /Бесплатный лимит/);
  assert.equal(upstream.mock.callCount(), 2);
});

test("rejects cross-origin, invalid and sensitive inputs before contacting the model", async (t) => {
  withToken(t);
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response());
  const foreign = await POST(chat('{"message":"How does this work?"}', "https://other.example"));
  const broken = await POST(chat("{"));
  const tooLong = await POST(chat(JSON.stringify({ message: "ø".repeat(5000) })));
  const personal = await POST(chat('{"message":"Contact person@example.test"}'));
  assert.deepEqual([foreign.status, broken.status, tooLong.status, personal.status], [403, 400, 413, 400]);
  assert.equal(upstream.mock.callCount(), 0);
});

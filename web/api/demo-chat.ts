import { money, requests, transactions } from "../src/demo/syntheticBank";

const gateway = "https://ai-gateway.vercel.sh/v1";
const modelId = "nvidia/nemotron-3.5-lightning-free";
const maxBodyBytes = 4096;
const maxMessageLength = 600;
const unavailable = "Чат временно недоступен. Попробуйте позже.";
const limitReached = "Бесплатный лимит чата исчерпан. Попробуйте позже.";

const demoFacts = requests.map((item) => {
  const payment = transactions.find((row) => row.id === item.transactionId);
  return `${item.id}: ${item.name}, ${item.customerId}, ${item.transactionId}, ${money(item.amountCents, item.currency)}. ${item.subject}. ${payment ? `Merchant: ${payment.merchant}.` : "Payment not found."}`;
}).join("\n");

const systemMessage = [
  "You are the assistant in ShadowBank, a fictional banking operations demo. All names, IDs, and payments below are synthetic.",
  "Answer the visitor's questions about this demo in their language. Use plain text, one to three short sentences, or a short list if asked for steps.",
  "In the demo, open a request, find its payment, then match the transaction ID, customer ID, amount and currency. A person must review and confirm before a simulated dispute is created. A missing payment, mismatch, or duplicate prevents creation.",
  "You can explain what to click, but you can't operate the interface, access accounts or know whether a particular action was taken in this session. Never claim to have executed an action. Decline questions requiring real account data or actions. Ask visitors to avoid personal data.",
  demoFacts,
].join("\n");

function reply(body: { reply: string } | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isFreePrice(value: unknown) {
  return value === 0 || (typeof value === "string" && /^0(?:\.0+)?$/.test(value));
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ error: "Откройте чат на странице ShadowBank." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return reply({ error: "Отправьте текст вопроса в формате JSON." }, 415);
  }

  const reader = request.body?.getReader();
  if (!reader) return reply({ error: "Введите вопрос." }, 400);

  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  let input: { message?: unknown } | null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        return reply({ error: "Сообщение слишком длинное." }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    input = JSON.parse(body + decoder.decode());
  } catch {
    return reply({ error: "Не удалось прочитать сообщение." }, 400);
  }
  const message = typeof input?.message === "string" ? input.message.trim() : "";
  if (!message || message.length > maxMessageLength) {
    return reply({ error: `Введите вопрос длиной до ${maxMessageLength} символов.` }, 400);
  }
  if (/\b(?:\d[ -]?){12,18}\d\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu.test(message)) {
    return reply({ error: "Уберите персональные данные и повторите вопрос." }, 400);
  }

  const token = (process.env.VERCEL === "1" ? request.headers.get("x-vercel-oidc-token") : null)
    || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return reply({ error: unavailable }, 503);

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
  const authorization = { Authorization: `Bearer ${token}` };
  try {
    const catalog = await fetch(`${gateway}/models/${modelId}`, {
      headers: authorization,
      signal,
      redirect: "error",
      cache: "no-store",
    });
    if (!catalog.ok) return reply({ error: unavailable }, 503);
    const metadata = await catalog.json() as { id?: string; pricing?: { input?: unknown; output?: unknown } } | null;
    if (metadata?.id !== modelId || !isFreePrice(metadata.pricing?.input) || !isFreePrice(metadata.pricing?.output)) {
      return reply({ error: "Бесплатная модель сейчас недоступна." }, 503);
    }

    const completion = await fetch(`${gateway}/chat/completions`, {
      method: "POST",
      headers: { ...authorization, "Content-Type": "application/json" },
      signal,
      redirect: "error",
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "system", content: systemMessage }, { role: "user", content: message }],
        temperature: 0.25,
        max_tokens: 360,
        reasoning_effort: "none",
      }),
    });
    if (completion.status === 402 || completion.status === 429) {
      return reply({ error: limitReached }, 429);
    }
    if (completion.status === 401 || completion.status === 403) {
      return reply({ error: unavailable }, 503);
    }
    if (!completion.ok) return reply({ error: unavailable }, 502);

    const generated = await completion.json() as { choices?: { message?: { content?: unknown } }[] } | null;
    const content = generated?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return reply({ error: "Модель не вернула ответ. Попробуйте переформулировать вопрос." }, 502);
    }
    return reply({ reply: content.trim().slice(0, 3200) });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return reply({ error: "Модель не успела ответить. Попробуйте ещё раз." }, 504);
    }
    return reply({ error: unavailable }, 502);
  }
}

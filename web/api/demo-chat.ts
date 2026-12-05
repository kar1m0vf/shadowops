import { answerDemoQuestion } from "../server/demo-assistant.js";

const maxBodyBytes = 4096;
const maxMessageLength = 600;
let active = false;

function reply(body: { reply: string } | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  return handleDemoChat(request, answerDemoQuestion);
}

export async function handleDemoChat(
  request: Request,
  answerQuestion: (question: string) => Promise<string>,
) {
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
    return reply({ error: "Введите вопрос длиной до 600 символов." }, 400);
  }
  if (/\b(?:\d[ -]?){12,18}\d\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu.test(message)) {
    return reply({ error: "Уберите персональные данные и повторите вопрос." }, 400);
  }

  if (active) {
    return reply({ error: "Чат занят. Попробуйте через несколько секунд." }, 429);
  }
  active = true;
  try {
    return reply({ reply: await answerQuestion(message) });
  } catch (error) {
    console.warn("demo-chat inference failed", error instanceof Error ? error.name : "unknown error");
    return reply({ error: "Чат временно недоступен. Попробуйте позже." }, 503);
  } finally {
    active = false;
  }
}

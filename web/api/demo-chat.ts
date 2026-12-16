import { answerDemoQuestion } from "../server/demo-assistant.js";
import {
  demoChatRequestSchema,
  type DemoChatAnswer,
  type DemoChatContext,
  type DemoChatHints,
} from "../src/demo/demo-chat-protocol.js";

const maxBodyBytes = 4096;
let active = false;

function reply(body: DemoChatAnswer | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  return handleDemoChat(request, answerDemoQuestion);
}

export async function handleDemoChat(
  request: Request,
  answerQuestion: (question: string, context?: DemoChatContext, hints?: DemoChatHints) => Promise<DemoChatAnswer>,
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
  let input: unknown;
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
  const parsed = demoChatRequestSchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => ["context", "view", "focus", "locale"].includes(String(issue.path[0])))) {
      return reply({ error: "Не удалось прочитать контекст диалога. Начните новый диалог." }, 400);
    }
    return reply({ error: "Введите вопрос длиной до 600 символов." }, 400);
  }
  const { message, context, ...hints } = parsed.data;
  if (/\b(?:\d[ -]?){12,18}\d\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu.test(message)) {
    return reply({ error: "Уберите персональные данные и повторите вопрос." }, 400);
  }

  if (active) {
    return reply({ error: "Чат занят. Попробуйте через несколько секунд." }, 429);
  }
  active = true;
  try {
    return reply(await answerQuestion(message, context, hints));
  } catch (error) {
    console.warn("demo-chat inference failed", error instanceof Error ? error.name : "unknown error");
    return reply({ error: "Чат временно недоступен. Попробуйте позже." }, 503);
  } finally {
    active = false;
  }
}

import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ArrowUp, MessageCircle, RotateCcw } from "lucide-react";
import { z } from "zod";
import {
  demoChatAnswerSchema,
  demoChatMessageLimit,
  type DemoChatContext,
  type DemoChatFocus,
  type DemoChatView,
} from "./demo-chat-protocol";
import { localize, localizeNotice, type DemoLocale } from "./locale";
import { requests } from "./syntheticBank";
import "./demoChat.css";

const staticPreview = import.meta.env.VITE_STATIC_PREVIEW === "true";
const errorSchema = z.object({ error: z.string().trim().min(1).max(400) });

const phaseNames = {
  en: {
    review: "In review", running: "Replaying workflow", matched: "Payment matched",
    pending: "Awaiting confirmation", created: "Sample dispute created", blocked: "Verification failed",
  },
  ru: {
    review: "На проверке", running: "Выполняется сценарий", matched: "Платёж сверен",
    pending: "Ждём подтверждения", created: "Тестовый спор оформлен", blocked: "Сверка не пройдена",
  },
};

type Topic = DemoChatFocus | "date" | "missing" | "compare" | "dates";
type Phase = DemoChatView["phase"];
type Turn = { id: number; question: string; reply: string };
type Memory = { context?: DemoChatContext; focus?: DemoChatFocus };
type Suggestion = { text: string; key: string };
type PendingQuestion = { message: string; source: "manual" } | {
  message: string;
  source: "suggestion";
  key: string;
};
type LastAnswer = { memory: Memory; suggested?: string };
export type DemoChatHandle = { open: (trigger: HTMLButtonElement) => void };

function topicKey(topic: Topic, ids: readonly string[], view?: DemoChatView) {
  const stage = ids.length === 1 && ids[0] === view?.requestId &&
    (topic === "next" || topic === "disputeStatus" || topic === "block") ? view.phase : "";
  return `${topic}:${[...ids].sort().join(",")}:${stage}`;
}

const normalized = (text: string) => text.normalize("NFKC").toLowerCase()
  .replace(/[’‘]/g, "'").replace(/[.?!]+$/, "").replace(/\s+/g, " ").trim();

function caseQuestion(locale: DemoLocale, id: string, topic: Topic, phase?: Phase) {
  const ru = locale === "ru";
  // Named references bind to the open case even after a question about another customer.
  switch (topic) {
    case "reason":
      return ru ? `Почему ${id === "REQ-1001" ? "Алекс" : "Сэм"} оспаривает платёж?`
        : `Why is ${id === "REQ-1001" ? "Alex" : "Sam"} disputing this payment?`;
    case "missing": return ru ? `Есть ли платёж по ${id} в реестре?` : `Is the payment for ${id} in the register?`;
    case "verify": return ru ? `Что нужно сверить по ${id}?` : `What should I check for ${id}?`;
    case "next":
      if (phase === "pending") return ru ? `Как подтвердить спор по ${id}?` : `How do I confirm the dispute for ${id}?`;
      if (phase === "matched") return ru ? `Какой следующий шаг после сверки ${id}?` : `What should I do next after matching ${id}?`;
      return ru ? `Какой следующий шаг по ${id}?` : `What is the next step for ${id}?`;
    case "disputeStatus":
      if (phase === "created") return ru ? `Создан ли спор по ${id}?` : `Was a dispute created for ${id}?`;
      if (phase === "pending") return ru ? `На каком этапе подтверждение спора по ${id}?` : `Is the dispute pending for ${id}?`;
      if (phase === "running") return ru ? `На каком этапе спор по ${id}?` : `What stage is the dispute for ${id} in?`;
      return ru ? `Какой статус спора по ${id}?` : `What is the dispute status for ${id}?`;
    case "paymentStatus": return ru ? `Какой статус платежа по ${id}?` : `What is the payment status for ${id}?`;
    case "amount": return ru ? `Какая сумма платежа по ${id}?` : `What is the payment amount for ${id}?`;
    case "date": return ru ? `Когда прошёл платёж по ${id}?` : `When was the payment for ${id} made?`;
    case "merchant": return ru ? `Кто получатель платежа по ${id}?` : `What is the merchant for ${id}?`;
    case "block": return ru ? `Почему проверка ${id} заблокирована?` : `Why is ${id} blocked?`;
    default: return undefined;
  }
}

const firstTopics: Record<Phase, readonly Topic[]> = {
  review: ["reason", "verify"],
  running: ["disputeStatus", "reason"],
  matched: ["next", "paymentStatus"],
  pending: ["verify", "next"],
  created: ["disputeStatus", "paymentStatus"],
  blocked: ["block", "verify"],
};

function relatedTopics(phase: Phase | undefined, focus: DemoChatFocus | undefined): readonly Topic[] {
  if (phase === "blocked") return focus === "block" ? ["verify"] : ["block", "verify"];
  if (phase === "created") return focus === "disputeStatus" ? ["paymentStatus"] : ["disputeStatus", "paymentStatus"];
  if (phase === "running") return focus === "reason" ? ["disputeStatus"] : ["disputeStatus", "reason"];
  if (phase === "pending") return focus === "verify" ? ["next", "disputeStatus"] : ["verify", "disputeStatus"];
  switch (focus) {
    case "reason": return ["verify", "merchant"];
    case "verify": return phase ? ["next", "amount"] : ["amount", "paymentStatus"];
    case "next": return ["paymentStatus", "amount"];
    case "paymentStatus": return phase ? ["disputeStatus", "date"] : ["date", "merchant"];
    case "disputeStatus": return phase ? ["next", "verify"] : ["paymentStatus"];
    case "amount": return ["merchant", "date"];
    case "merchant": return ["date", "amount"];
    case "payment":
    case "request":
    case "count": return ["reason", "verify"];
    default: return [];
  }
}

function suggestionsFor(locale: DemoLocale, view: DemoChatView | undefined, last: LastAnswer | undefined,
  answered: ReadonlySet<string>): Suggestion[] {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const ids = last?.memory.context?.requestIds ?? [];
  const focus = last?.memory.focus;
  function suggest(topic: Topic, scope: readonly string[], text?: string, scopedView?: DemoChatView) {
    const key = topicKey(topic, scope, scopedView);
    return text && !answered.has(key) && !answered.has("text:" + normalized(text)) ? [{ text, key }] : [];
  }
  function forCase(id: string, scopedView?: DemoChatView) {
    const phase = scopedView?.phase;
    const topics = id === "REQ-1003" ? ["missing"] as const
      : ids.length && ids.includes(id) ? relatedTopics(phase, focus)
        : phase ? firstTopics[phase] : [];
    return topics.flatMap((topic) => suggest(topic, [id], caseQuestion(locale, id, topic, phase), scopedView));
  }
  if (view) {
    // A genuine clarification miss isn't a reason to push the initial chips again.
    if (last && !ids.length) return [];
    return forCase(view.requestId, view);
  }
  if (ids.length === 1) return forCase(ids[0]);
  if (ids.length > 1) return [
    ...suggest("compare", ids, t("У кого сумма больше?")),
    ...suggest("dates", ids, t("Когда прошли эти платежи?")),
  ];
  if (last?.suggested === topicKey("next", [])) {
    return suggest("verify", [], locale === "ru" ? "Что нужно сверить?" : "What should I check?");
  }
  return last ? [] : [
    ...suggest("next", [], t("Как оформить спор по платежу?")),
    ...suggest("payment", ["REQ-1002"], t("Что за платёж у Сэма?")),
  ];
}

function answeredBy(message: string, source: PendingQuestion, memory: Memory, view?: DemoChatView) {
  const ids = memory.context?.requestIds ?? [];
  const fields = memory.context?.fields ?? [];
  const keys = ["text:" + normalized(message)];
  if (source.source === "suggestion") keys.push(source.key);
  for (const id of ids) {
    const add = (topic: Topic) => keys.push(topicKey(topic, [id], view));
    if (memory.focus) add(memory.focus);
    if (id === "REQ-1003") add("missing");
    if (fields.includes("merchant")) add("merchant");
    if (fields.includes("amount")) add("amount");
    if (fields.includes("date")) add("date");
    if (fields.includes("status") && memory.focus !== "disputeStatus") add("paymentStatus");
    if (id === view?.requestId) {
      if (memory.focus === "next") add("disputeStatus");
      if (view.phase === "blocked" && memory.focus === "verify") add("block");
    }
  }
  if (ids.length > 1) {
    if (memory.focus === "amount") keys.push(topicKey("compare", ids));
    if (fields.includes("date")) keys.push(topicKey("dates", ids));
  }
  return keys;
}

export default function DemoChat({ ref, locale, view }: {
  ref: Ref<DemoChatHandle>;
  locale: DemoLocale;
  view?: DemoChatView;
}) {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [memory, setMemory] = useState<Memory>({});
  const [lastAnswer, setLastAnswer] = useState<LastAnswer>();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const turnId = useRef(0);
  const [pending, setPending] = useState<PendingQuestion>();
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLParagraphElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);

  function cancelRequest() {
    request.current?.abort();
    request.current = null;
  }

  function clearHistory() {
    cancelRequest();
    setMemory({});
    setLastAnswer(undefined);
    setTurns([]);
    setPending(undefined);
    setError("");
  }

  // The replay can advance behind the dialog. Keep the draft and keyboard, but
  // never let an answer from the previous phase become the new conversation.
  useLayoutEffect(() => {
    clearHistory();
    return cancelRequest;
  }, [view?.phase]);

  useLayoutEffect(() => {
    const list = log.current;
    if (!list || !dialog.current?.open) return;
    // Scroll only the transcript, not the case behind it. Keep long replies
    // readable from the first line, even with the prompts on a small screen.
    list.scrollTop = pending || error ? list.scrollHeight : (latest.current?.offsetTop ?? 10) - 10;
  }, [turns, pending, error]);

  function openChat(trigger: HTMLButtonElement) {
    returnTo.current = trigger;
    dialog.current?.showModal();
    input.current?.focus({ preventScroll: true });
  }
  useImperativeHandle(ref, () => ({ open: openChat }), []);

  function closeChat() {
    cancelRequest();
    if (pending?.source === "manual") setQuestion((draft) => draft || pending.message);
    setPending(undefined);
    const trigger = returnTo.current;
    (trigger?.isConnected && !trigger.disabled ? trigger : launcher.current)?.focus({ preventScroll: true });
  }

  function resetChat() {
    clearHistory();
    setAnswered(new Set());
    setQuestion("");
    input.current?.focus({ preventScroll: true });
  }

  const visibleSuggestions = pending ? [] : suggestionsFor(locale, view, lastAnswer, answered);

  async function send(attempt: PendingQuestion) {
    const { message, source } = attempt;
    if (staticPreview || !message || request.current || !dialog.current?.open) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65_000);
    request.current = controller;
    setPending(attempt);
    setError("");
    if (source === "manual") setQuestion("");
    // The selected button leaves the transcript when the request starts.
    else log.current?.focus({ preventScroll: true });
    try {
      const response = await fetch("/api/demo-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, locale, view, context: memory.context, focus: memory.focus }),
        signal: controller.signal,
      });
      const data: unknown = await response.json().catch(() => null);
      if (request.current !== controller || !dialog.current?.open) return;
      if (!response.ok) {
        const parsed = errorSchema.safeParse(data);
        throw new Error(parsed.success ? parsed.data.error : "Сейчас чат недоступен. Попробуйте чуть позже.");
      }
      const answer = demoChatAnswerSchema.safeParse(data);
      if (!answer.success) throw new Error("Не удалось прочитать ответ модели. Попробуйте ещё раз.");
      const { reply, context, focus } = answer.data;
      const nextMemory = context?.requestIds.length ? { context, focus } : {};
      const completed = { id: ++turnId.current, question: message, reply };
      setTurns((history) => [...history.slice(-9), completed]);
      setMemory(nextMemory);
      setLastAnswer({ memory: nextMemory, suggested: source === "suggestion" ? attempt.key : undefined });
      const covered = answeredBy(message, attempt, nextMemory, view);
      setAnswered((previous) => new Set([...previous, ...covered]));
    } catch (problem) {
      if (request.current !== controller || !dialog.current?.open) return;
      const detail = controller.signal.aborted
        ? "Модель не успела ответить. Попробуйте ещё раз."
        : problem instanceof TypeError
          ? "Не удалось связаться с чатом. Проверьте подключение."
          : problem instanceof Error
            ? problem.message
            : "Не удалось получить ответ. Попробуйте позже.";
      setError(detail);
      if (source === "manual") setQuestion((draft) => draft || message);
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setPending(undefined);
      }
    }
  }

  return (
    <>
      <button
        ref={launcher}
        className="bank-chat-launcher"
        type="button"
        aria-haspopup="dialog"
        aria-controls="bank-chat-dialog"
        aria-label={t("Чат с ИИ")}
        onClick={(event) => openChat(event.currentTarget)}
      >
        <MessageCircle size={20} aria-hidden="true" />
        <span>{t("Чат с ИИ")}</span>
      </button>
      <dialog
        ref={dialog}
        id="bank-chat-dialog"
        className="bank-chat-dialog"
        aria-labelledby="bank-chat-title"
        aria-describedby={view ? "bank-chat-case bank-chat-note" : "bank-chat-note"}
        onClose={closeChat}
      >
        <div className="bank-chat-header">
          <div>
            <h2 id="bank-chat-title">{t("Чат с ИИ")}</h2>
            {!view && <p>{t("Помощь с демо ShadowBank")}</p>}
          </div>
          <div className="bank-chat-header-actions">
            {(turns.length > 0 || pending || error) && (
              <button
                className="bank-chat-reset"
                type="button"
                aria-label={t("Начать новый диалог")}
                title={t("Новый диалог")}
                onClick={resetChat}
              >
                <RotateCcw size={17} aria-hidden="true" />
              </button>
            )}
            <button
              className="bank-chat-close"
              type="button"
              aria-label={t("Закрыть чат")}
              onClick={() => dialog.current?.close()}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          {view && (
            <div id="bank-chat-case" className="bank-chat-case" role="status">
              <span className="bank-id">{locale === "ru" ? "Открыто" : "Open case"} · {view.requestId}</span>
              <strong>{requests.find((item) => item.id === view.requestId)?.name}</strong>
              <span className="bank-chat-phase">{phaseNames[locale][view.phase]}</span>
            </div>
          )}
        </div>
        {staticPreview ? (
          <div className="bank-chat-log">
            <p className="bank-chat-intro" id="bank-chat-note">{t("В этом превью чат с ИИ отключён. Ниже справка по демо.")}</p>
            <details open>
              <summary>{t("Как оформить спор по платежу?")}</summary>
              <p>{t("Выберите клиента и нажмите «Найти платёж». Если данные совпадут, нажмите «Оформить спор» и проверьте сумму перед подтверждением.")}</p>
            </details>
            <details>
              <summary>{t("Что делает сценарий?")}</summary>
              <p>{t("ShadowOps повторяет действия из записи на тестовых данных. Перед оформлением спора он ждёт вашего решения.")}</p>
            </details>
          </div>
        ) : <>
        <div ref={log} className="bank-chat-log" tabIndex={0} role="log" aria-label={t("Сообщения")}>
          {!turns.length && !pending && !error && (
            <p className="bank-chat-intro">
              {view
                ? locale === "ru" ? "Спросите об открытом обращении или назовите другого клиента."
                  : "Ask about this case, or name another customer."
                : t("Спросите о платеже или о том, как оформить спор. Можно уточнить детали следующим сообщением.")}
            </p>
          )}
          {turns.map((turn, index) => (
            <div className="bank-chat-turn" key={turn.id}>
              <p className="bank-chat-question">{turn.question}</p>
              <p ref={index === turns.length - 1 ? latest : undefined} className="bank-chat-reply">{turn.reply}</p>
            </div>
          ))}
          {visibleSuggestions.length > 0 && (
            <div className="bank-chat-prompts">
              {visibleSuggestions.map((suggestion) => (
                <button
                  key={suggestion.key}
                  type="button"
                  onClick={() => void send({ message: suggestion.text, source: "suggestion", key: suggestion.key })}
                >{suggestion.text}</button>
              ))}
            </div>
          )}
          {pending && (
            <div className="bank-chat-turn">
              <p className="bank-chat-question">{pending.message}</p>
              <div className="bank-chat-pending">
                <span className="sr-only">{t("Модель готовит ответ…")}</span>
                <span className="bank-chat-dots" aria-hidden="true"><i /><i /><i /></span>
              </div>
            </div>
          )}
          {error && <p className="bank-chat-error" role="alert">{localizeNotice(locale, error)}</p>}
        </div>
        <form className="bank-chat-form" onSubmit={(event) => {
          event.preventDefault();
          void send({ message: question.trim(), source: "manual" });
        }}>
          <div className="bank-chat-compose">
            <textarea
              ref={input}
              rows={2}
              aria-label={t("Вопрос об учебном банке")}
              placeholder={t("Задайте вопрос…")}
              maxLength={demoChatMessageLimit}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              className="bank-chat-send"
              type="submit"
              disabled={!question.trim() || !!pending}
              aria-label={t("Отправить вопрос")}
            >
              <ArrowUp size={19} aria-hidden="true" />
            </button>
          </div>
          <p id="bank-chat-note">{locale === "ru"
            ? "Чат не меняет учебные данные. Не вводите личные сведения."
            : "Chat can’t change sample records. Don’t enter personal information."}</p>
        </form>
        </>}
      </dialog>
    </>
  );
}

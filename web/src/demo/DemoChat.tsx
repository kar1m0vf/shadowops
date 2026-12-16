import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ArrowUp, MessageCircle, RotateCcw, X } from "lucide-react";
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

function caseSuggestions(locale: DemoLocale, view: DemoChatView) {
  const id = view.requestId;
  const ru = locale === "ru";
  // Every suggestion identifies the open case, even after asking about a different customer.
  const verify = ru ? `Что нужно сверить по ${id}?` : `What should I check for ${id}?`;
  const next = ru ? `Какой следующий шаг по ${id}?` : `What is the next step for ${id}?`;
  const status = ru ? `Какой статус спора по ${id}?` : `What is the dispute status for ${id}?`;
  const payment = ru ? `Какой статус платежа по ${id}?` : `What is the payment status for ${id}?`;
  const reason = id === "REQ-1003"
    ? ru ? `Есть ли платёж по ${id} в реестре?` : `Is the payment for ${id} in the register?`
    : ru ? `Почему ${id === "REQ-1001" ? "Алекс" : "Сэм"} оспаривает платёж?`
      : `Why is ${id === "REQ-1001" ? "Alex" : "Sam"} disputing this payment?`;

  switch (view.phase) {
    case "review": return [reason, verify, next];
    case "running": return [status, verify, reason];
    case "matched": return [next, payment, reason];
    case "pending": return [verify, next, status];
    case "created": return [status, payment, reason];
    case "blocked": return [ru ? `Почему проверка ${id} заблокирована?` : `Why is ${id} blocked?`, verify, next];
  }
}

type Turn = { question: string; reply: string };
type PendingQuestion = { message: string; source: "manual" | "suggestion" };
type Memory = { context?: DemoChatContext; focus?: DemoChatFocus };
export type DemoChatHandle = { open: (trigger: HTMLButtonElement) => void };

export default function DemoChat({ ref, locale, view }: {
  ref: Ref<DemoChatHandle>;
  locale: DemoLocale;
  view?: DemoChatView;
}) {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [memory, setMemory] = useState<Memory>({});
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
    setQuestion("");
    input.current?.focus({ preventScroll: true });
  }

  const previous = turns.at(-1)?.question;
  const subjects = memory.context?.requestIds ?? [];
  const suggestions = view
    ? caseSuggestions(locale, view)
    : !subjects.length
      ? [t("Как оформить спор по платежу?"), t("Что за платёж у Сэма?")]
      : subjects.length > 1
        ? [t("У кого сумма больше?"), t("Когда прошли эти платежи?")]
        : [t("Какая сумма?"), t("Когда прошёл платёж?")];
  const visibleSuggestions = pending ? [] : suggestions.filter((item) => item !== previous).slice(0, 2);

  async function send({ message, source }: PendingQuestion) {
    if (staticPreview || !message || request.current || !dialog.current?.open) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65_000);
    request.current = controller;
    setPending({ message, source });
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
      setTurns((history) => [...history.slice(-9), { question: message, reply }]);
      setMemory(context?.requestIds.length ? { context, focus } : {});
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
                className="bank-chat-close"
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
              <X size={19} aria-hidden="true" />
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
            <div className="bank-chat-turn" key={index}>
              <p className="bank-chat-question">{turn.question}</p>
              <p ref={index === turns.length - 1 ? latest : undefined} className="bank-chat-reply">{turn.reply}</p>
            </div>
          ))}
          {visibleSuggestions.length > 0 && (
            <div className="bank-chat-prompts">
              {visibleSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={(event) => {
                    if (event.detail <= 1) void send({ message: suggestion, source: "suggestion" });
                  }}
                >{suggestion}</button>
              ))}
            </div>
          )}
          {pending && (
            <div className="bank-chat-turn">
              <p className="bank-chat-question">{pending.message}</p>
              <p className="bank-chat-pending">{locale === "ru" ? "Готовлю ответ…" : "Preparing a reply…"}</p>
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

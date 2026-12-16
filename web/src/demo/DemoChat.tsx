import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, MessageCircle, RotateCcw, X } from "lucide-react";
import { z } from "zod";
import {
  demoChatAnswerSchema,
  demoChatMessageLimit,
  type DemoChatContext,
} from "./demo-chat-protocol";
import "./demoChat.css";
import { localize, localizeNotice, type DemoLocale } from "./locale";

const staticPreview = import.meta.env.VITE_STATIC_PREVIEW === "true";
const errorSchema = z.object({ error: z.string().trim().min(1).max(400) });
const suggestions = [
  "Как оформить спор по платежу?",
  "Что за платёж у Сэма?",
] as const;
const paymentSuggestions = ["Какая сумма?", "Когда прошёл платёж?"] as const;
const comparisonSuggestions = ["У кого сумма больше?", "Когда прошли эти платежи?"] as const;

type Turn = { question: string; reply?: string };

export default function DemoChat({ locale }: { locale: DemoLocale }) {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [context, setContext] = useState<DemoChatContext>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (dialog.current?.open) end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, error, sending]);

  function openChat() {
    dialog.current?.showModal();
    input.current?.focus();
  }

  function resetChat() {
    setContext(undefined);
    setTurns([]);
    setQuestion("");
    setError("");
    input.current?.focus();
  }

  const followUps = context && context.requestIds.length > 1
    ? comparisonSuggestions
    : paymentSuggestions;
  const visibleSuggestions = !turns.length
    ? suggestions
    : !sending && !error && context?.requestIds.length
      ? followUps
      : [];

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = question.trim();
    if (staticPreview || !message || request.current) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65_000);
    request.current = controller;
    setSending(true);
    setError("");
    setTurns((history) => [...history.slice(-9), { question: message }]);
    setQuestion("");
    try {
      const response = await fetch("/api/demo-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, context }),
        signal: controller.signal,
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = errorSchema.safeParse(data);
        throw new Error(parsed.success ? parsed.data.error : "Сейчас чат недоступен. Попробуйте чуть позже.");
      }
      const answer = demoChatAnswerSchema.safeParse(data);
      if (!answer.success) throw new Error("Не удалось прочитать ответ модели. Попробуйте ещё раз.");
      setTurns((history) => [...history.slice(0, -1), { question: message, reply: answer.data.reply }]);
      setContext(answer.data.context);
    } catch (problem) {
      const detail = controller.signal.aborted
        ? "Модель не успела ответить. Попробуйте ещё раз."
        : problem instanceof TypeError
          ? "Не удалось связаться с чатом. Проверьте подключение."
          : problem instanceof Error
            ? problem.message
            : "Не удалось получить ответ. Попробуйте позже.";
      setError(detail);
      setTurns((history) => history.slice(0, -1));
      setQuestion((draft) => draft || message);
    } finally {
      window.clearTimeout(timer);
      request.current = null;
      setSending(false);
    }
  }

  return (
    <>
      <button
        ref={launcher}
        className="bank-chat-launcher"
        type="button"
        aria-haspopup="dialog"
        aria-label={t("Чат с ИИ")}
        onClick={openChat}
      >
        <MessageCircle size={20} aria-hidden="true" />
        <span>{t("Чат с ИИ")}</span>
      </button>
      <dialog
        ref={dialog}
        className="bank-chat-dialog"
        aria-labelledby="bank-chat-title"
        aria-describedby="bank-chat-note"
        onClose={() => launcher.current?.focus()}
      >
        <div className="bank-chat-header">
          <div>
            <h2 id="bank-chat-title">{t("Чат с ИИ")}</h2>
            <p>{t("Помощь с демо ShadowBank")}</p>
          </div>
          <div className="bank-chat-header-actions">
            {turns.length > 0 && (
              <button
                className="bank-chat-close"
                type="button"
                aria-label={t("Начать новый диалог")}
                title={t("Новый диалог")}
                disabled={sending}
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
        <div className="bank-chat-log" role="log" aria-label={t("Сообщения")}>
          {!turns.length && (
            <p className="bank-chat-intro">
              {t("Спросите о платеже или о том, как оформить спор. Можно уточнить детали следующим сообщением.")}
            </p>
          )}
          {turns.map((turn, index) => (
            <div className="bank-chat-turn" key={index}>
              <p className="bank-chat-question">{turn.question}</p>
              {turn.reply && <p className="bank-chat-reply">{turn.reply}</p>}
            </div>
          ))}
          {visibleSuggestions.length > 0 && (
            <div className="bank-chat-prompts">
              {visibleSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    setQuestion(t(suggestion));
                    input.current?.focus();
                  }}
                >{t(suggestion)}</button>
              ))}
            </div>
          )}
          {sending && <p className="bank-chat-pending">{t("Модель готовит ответ…")}</p>}
          {error && <p className="bank-chat-error" role="alert">{localizeNotice(locale, error)}</p>}
          <div ref={end} />
        </div>
        <form className="bank-chat-form" onSubmit={(event) => void send(event)}>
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
              disabled={!question.trim() || sending}
              aria-label={t("Отправить вопрос")}
            >
              <ArrowUp size={19} aria-hidden="true" />
            </button>
          </div>
          <p id="bank-chat-note">{t("ИИ отвечает по учебным данным. Не вводите личные сведения.")}</p>
        </form>
        </>}
      </dialog>
    </>
  );
}

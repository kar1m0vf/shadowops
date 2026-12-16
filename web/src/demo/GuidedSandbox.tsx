import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Check, ChevronRight, CircleAlert, Clock3, FileCheck2, MessageCircle, Play, Search } from "lucide-react";
import type { Archive } from "./archive";
import type { DemoChatView } from "./demo-chat-protocol";
import { dateLocale, localize, localizeNotice, type DemoLocale } from "./locale";
import {
  createDispute, money, requests, transactions, validateTransaction,
  type Dispute, type Request, type Transaction,
} from "./syntheticBank";

const firstRequest = requests[1];
const orderedRequests = [firstRequest, ...requests.filter((request) => request !== firstRequest)];
const workflowText = {
  en: {
    intro: "Check a sample payment manually. Replay pauses for your confirmation.",
    replay: "Replay recorded workflow",
    waiting: "Waiting for your confirmation. No dispute has been created yet.",
    review: "Review details",
    decision: "Review sample dispute",
    ask: "Ask about this case",
  },
  ru: {
    intro: "Сверьте тестовый платёж вручную. Сценарий остановится перед подтверждением.",
    replay: "Повторить записанный сценарий",
    waiting: "Ждём вашего подтверждения. Спор ещё не оформлен.",
    review: "Проверить детали",
    decision: "Проверка тестового спора",
    ask: "Спросить об обращении",
  },
};
const requestMessages: Record<string, string> = {
  "REQ-1002": "Мой заказ в Harbor Books отменили, но платёж от 7 октября всё ещё в выписке. Прошу проверить списание и оформить спор.",
  "REQ-1001": "В выписке есть платёж в Northstar Supplies от 6 октября. Я не узнаю эту покупку. Прошу проверить списание и оформить спор.",
  "REQ-1003": "Хочу оспорить платёж на $75.00 с номером TXN-99999. Прошу проверить, есть ли такая транзакция в реестре.",
};

function Avatar({ name }: { name: string }) {
  const initials = name.split(" ").map((part) => part[0]).join("");
  return <span className="bank-avatar" aria-hidden="true">{initials}</span>;
}

function RequestStatus({ dispute, locale }: { dispute?: Dispute; locale: DemoLocale }) {
  return <span className={dispute ? "bank-status bank-status-success" : "bank-status"}>
    {dispute ? <Check size={14} aria-hidden="true" /> : <Clock3 size={13} aria-hidden="true" />}
    <span>{localize(locale, dispute ? "Спор оформлен" : "На проверке")}</span>
  </span>;
}

export default function GuidedSandbox({
  locale,
  archive,
  archiveError,
  page,
  onAskCase,
  onViewChange,
}: {
  locale: DemoLocale;
  archive: Archive | null;
  archiveError: string;
  page: "interactive" | "transactions";
  onAskCase: (trigger: HTMLButtonElement) => void;
  onViewChange: (view: DemoChatView) => void;
}) {
  const copy = workflowText[locale];
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const displayDate = (date: string) => new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: "medium", timeZone: "UTC",
  }).format(new Date(date));
  const [selected, setSelected] = useState(firstRequest);
  const [value, setValue] = useState(firstRequest.transactionId);
  const [transaction, setTransaction] = useState<Transaction>();
  const [checked, setChecked] = useState(false);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [issue, setIssue] = useState("");
  const [progress, setProgress] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const mounted = useRef(false);
  const decisionHeading = useRef<HTMLHeadingElement>(null);
  const dispute = disputes.find((item) => item.requestId === selected.id);
  const verified = checked && transaction && !issue;
  // A manual review has index -1. The recorded replay can still be finishing
  // its log after approval, when the simulated dispute already exists.
  const phase: DemoChatView["phase"] = dispute ? "created"
    : issue ? "blocked"
    : pending !== null ? "pending"
    : busy ? "running"
    : verified ? "matched" : "review";

  useLayoutEffect(() => {
    // Only the selected fixture ID and phase cross into chat, never form input.
    onViewChange({ requestId: selected.id as DemoChatView["requestId"], phase });
  }, [onViewChange, selected.id, phase]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function reviewDecision() {
    const heading = decisionHeading.current;
    if (!heading || phase !== "pending") return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  function selectRequest(request: Request) {
    if (busy || pending !== null || request.id === selected.id) return;
    setSelected(request);
    setLogs([]);
    setValue(request.transactionId);
    const saved = disputes.find((item) => item.requestId === request.id);
    const payment = saved && transactions.find((item) => item.id === saved.transactionId);
    setTransaction(payment);
    setChecked(!!payment);
    setIssue("");
    setProgress("");
  }

  function findPayment() {
    const found = transactions.find((item) => item.id === value.trim().toUpperCase());
    setTransaction(found);
    setChecked(false);
    const validation = validateTransaction(selected, found);
    if (!found) throw new Error("Транзакция не найдена. Проверьте номер платежа.");
    if (!validation.valid) throw new Error("Платёж не совпадает с данными обращения. Спор оформить нельзя.");
    return found;
  }

  function checkPayment() {
    if (busy || pending !== null || dispute) return;
    setLogs([]);
    setIssue("");
    setProgress("");
    try {
      findPayment();
      setChecked(true);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Не удалось сверить платёж.");
    }
  }

  async function runScenario(start = 0) {
    if (!archive || busy) return;
    setBusy(true);
    setIssue("");
    if (start === 0) setLogs([]);
    try {
      for (let index = start; index < archive.confirmed_skill.skill.steps.length; index++) {
        await new Promise((resolve) => setTimeout(resolve, 220));
        if (!mounted.current) return;
        const step = archive.confirmed_skill.skill.steps[index];
        const label = step.target?.label?.toLowerCase() ?? "";
        let result: string;

        if (step.action === "navigate") {
          result = "Открыто рабочее пространство";
          setChecked(false);
        } else if (step.action === "fill") {
          result = "Подставлен номер транзакции " + value;
        } else if (step.action === "set_checked") {
          if (step.checked) findPayment();
          setChecked(step.checked === true);
          result = step.checked ? "Детали платежа сверены" : "Отметка проверки снята";
        } else if (step.action === "click" && label.includes("investigate")) {
          result = "Открыто обращение " + selected.id;
        } else if (step.action === "click" && label.includes("search")) {
          findPayment();
          result = "Платёж найден и совпадает с обращением";
        } else if (step.action === "click" && label.includes("create dispute")) {
          findPayment();
          setChecked(true);
          setPending(index);
          setProgress("");
          setLogs((items) => [...items, "Событие №" + step.source_event_id + " · Ожидается подтверждение"]);
          return;
        } else if (step.action === "click" && label.includes("back")) {
          result = "Спор доступен в списке обращений";
        } else {
          throw new Error("Сценарий остановился на неизвестном шаге.");
        }

        setProgress(result);
        setLogs((items) => [...items, "Событие №" + step.source_event_id + " · " + result]);
      }
      setProgress("");
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Сценарий приостановлен.");
      setProgress("");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function approve() {
    if (pending === null || busy || !verified || dispute) return;
    try {
      const created = createDispute(selected, transaction, checked, disputes);
      const simulated = { ...created, id: "SIM-" + created.id.slice(4) };
      setDisputes((items) => [...items, simulated]);
      setPending(null);
      if (pending >= 0) {
        setLogs((items) => [...items, "Оператор подтвердил " + simulated.id]);
        void runScenario(pending + 1);
      }
    } catch {
      setIssue("Не удалось оформить спор. Проверьте данные платежа.");
    }
  }

  if (page === "transactions") {
    return (
      <section className="bank-register">
        <header className="bank-heading">
          <div><h1>{t("Транзакции")}</h1><p>{t("Реестр тестовых платежей ShadowBank.")}</p></div>
          <a className="bank-button bank-button-secondary" href="#interactive">{t("К обращениям")} <ArrowRight size={17} /></a>
        </header>
        <table className="bank-table">
          <caption className="sr-only">{t("Реестр платежей")}</caption>
          <thead><tr><th>{t("Транзакция")}</th><th>{t("Получатель")}</th><th>{t("Клиент")}</th><th>{t("Дата")}</th><th>{t("Сумма")}</th></tr></thead>
          <tbody>
            {transactions.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.id}</th>
                <td data-label={t("Получатель")}>{item.merchant}</td>
                <td data-label={t("Клиент")}>{item.customerId}</td>
                <td data-label={t("Дата")}><time dateTime={item.date}>{locale === "ru" ? item.date.split("-").reverse().join(".") : displayDate(item.date)}</time></td>
                <td data-label={t("Сумма")} className="bank-amount">{money(item.amountCents, item.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }

  const locked = busy || pending !== null;
  const amount = money(selected.amountCents, selected.currency);

  return (
    <>
      <header className="bank-heading">
        <div>
          <h1>{t("Споры по платежам")}</h1>
          <p className="bank-workflow-note" data-phase={phase} role="status"
            aria-live={phase === "blocked" ? "off" : "polite"} aria-atomic="true">
            {phase === "pending" ? copy.waiting : phase === "blocked" ? localizeNotice(locale, issue) : copy.intro}
          </p>
        </div>
        {phase === "pending" ? (
          <button type="button" className="bank-button bank-button-primary bank-review"
            aria-controls="bank-decision" onClick={reviewDecision}>
            {copy.review} <ArrowDown size={16} aria-hidden="true" />
          </button>
        ) : (
          <button
            className="bank-button bank-button-secondary bank-run"
            type="button"
            disabled={locked || !archive || !!dispute || !value.trim()}
            onClick={() => void runScenario()}
          >
            <Play size={15} fill="currentColor" aria-hidden="true" />
            {busy ? t("Выполняется…") : copy.replay}
          </button>
        )}
      </header>
      {archiveError && <p className="bank-inline-error" role="alert">{localizeNotice(locale, archiveError)} {t("Можно сверить платёж вручную.")}</p>}

      <div className="bank-workspace">
        <section className="bank-request-list" aria-labelledby="bank-queue-title">
          <div className="bank-queue-head">
            <h2 id="bank-queue-title">{t("Очередь обращений")}</h2>
            <span className="bank-count">{String(orderedRequests.length).padStart(2, "0")}</span>
          </div>
          <div className="bank-column-head bank-label" aria-hidden="true"><span>{t("Клиент")}</span><span>{t("Сумма")}</span></div>
          <ul className="bank-requests">
            {orderedRequests.map((request) => (
              <li key={request.id}>
                <button
                  className="bank-row-button"
                  type="button"
                  aria-pressed={request.id === selected.id}
                  aria-controls="bank-inspector"
                  disabled={locked}
                  onClick={() => selectRequest(request)}
                >
                  <Avatar name={request.name} />
                  <span className="bank-row-id">
                    <strong>{request.name}</strong>
                    <span className="bank-id">{request.id}</span>
                  </span>
                  <span className="bank-row-summary">
                    <span className="bank-amount">{money(request.amountCents, request.currency)}</span>
                    <RequestStatus locale={locale} dispute={disputes.find((item) => item.requestId === request.id)} />
                  </span>
                  <ChevronRight className="bank-selector" size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="bank-request-detail" id="bank-inspector" aria-labelledby="bank-customer-name">
          <div className="bank-case" key={selected.id}>
            <header className="bank-customer">
              <Avatar name={selected.name} />
              <div>
                <h2 id="bank-customer-name">{selected.name}</h2>
                <span className="bank-id">{selected.id}</span>
              </div>
              <RequestStatus locale={locale} dispute={dispute} />
            </header>
            <p className="bank-customer-message">{locale === "en" ? selected.message : (requestMessages[selected.id] ?? selected.message)}</p>
            <button className="bank-case-ask" type="button" aria-haspopup="dialog" aria-controls="bank-chat-dialog"
              onClick={(event) => onAskCase(event.currentTarget)}>
              <MessageCircle size={16} aria-hidden="true" /> {copy.ask}
            </button>
            <dl className="bank-detail-facts bank-facts">
              <div><dt>{t("ID клиента")}</dt><dd>{selected.customerId}</dd></div>
              <div><dt>{t("Транзакция")}</dt><dd>{selected.transactionId}</dd></div>
              <div><dt>{t("Валюта")}</dt><dd>{selected.currency}</dd></div>
              <div><dt>{t("Сумма")}<span className="bank-facts-currency">, {selected.currency}</span></dt><dd className="bank-amount">{amount}</dd></div>
            </dl>
          </div>
          <form
            className="bank-detail-form"
            onSubmit={(event) => {
              event.preventDefault();
              checkPayment();
            }}
          >
            <div className="bank-check">
              <div className="bank-lookup">
                <h3><span className="bank-step-icon" aria-hidden="true">{verified ? <Check size={16} /> : 1}</span> {t("Найти платёж")}</h3>
                <label className="bank-label" htmlFor="bank-payment-id">{t("Номер транзакции")}</label>
                <input
                  id="bank-payment-id"
                  value={value}
                  maxLength={25}
                  disabled={locked || !!dispute}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setTransaction(undefined);
                    setChecked(false);
                    setIssue("");
                    setProgress("");
                    setLogs([]);
                  }}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button className={"bank-button " + (verified ? "bank-button-secondary" : "bank-button-primary")}
                  type="submit" disabled={locked || !value.trim() || !!dispute}>
                  <Search size={16} aria-hidden="true" /> {t("Найти платёж")}
                </button>
              </div>

              <div className="bank-result">
                {issue ? (
                  <div className="bank-inline-error" role="alert">
                    <CircleAlert size={18} aria-hidden="true" />
                    <p>{localizeNotice(locale, issue)} <a href="#transactions">{t("Открыть реестр")}</a></p>
                  </div>
                ) : verified ? (
                  <div className="bank-receipt" role="status">
                    <strong><Check size={16} aria-hidden="true" /> {t("Платёж найден")}</strong>
                    <dl>
                      <div><dt>{t("Транзакция")}</dt><dd>{transaction.id}</dd></div>
                      <div><dt>{t("Дата")}</dt><dd><time dateTime={transaction.date}>{locale === "ru" ? transaction.date.split("-").reverse().join(".") : displayDate(transaction.date)}</time></dd></div>
                      <div><dt>{t("Получатель")}</dt><dd>{transaction.merchant}</dd></div>
                      <div><dt>{t("Сумма")}</dt><dd>{money(transaction.amountCents, transaction.currency)}</dd></div>
                    </dl>
                  </div>
                ) : (
                  <div className="bank-awaiting">
                    <FileCheck2 size={23} strokeWidth={1.5} aria-hidden="true" />
                    <strong>{t("Сверка с реестром")}</strong>
                    <p>{t("Проверим номер транзакции, клиента, сумму и валюту по тестовым данным.")}</p>
                  </div>
                )}
              </div>
            </div>
            {progress && <p className="bank-progress" role="status">{localizeNotice(locale, progress)}</p>}

            <div id="bank-decision" className="bank-decision" data-active={!!verified}>
              <div>
                <h3 ref={decisionHeading} tabIndex={-1} aria-describedby={pending !== null ? "bank-decision-summary" : undefined}>
                  <span className="bank-step-icon" aria-hidden="true">{dispute ? <Check size={16} /> : 2}</span>
                  {pending !== null ? copy.decision : t(dispute ? "Спор оформлен" : "Оформить спор")}
                </h3>
                {dispute ? (
                  <p className="bank-confirmed" role="status">{locale === "ru" ? `Тестовый спор ${dispute.id} оформлен` : `Sample dispute ${dispute.id} created`} · {dispute.transactionId} · {amount}</p>
                ) : pending !== null ? (
                  <p id="bank-decision-summary">{selected.name} · {transaction?.id} · {amount}&nbsp;{selected.currency}</p>
                ) : (
                  <p>{t(verified ? "Данные совпадают. Для оформления нужно ваше подтверждение." : "Доступно после успешной сверки платежа.")}</p>
                )}
              </div>
              {dispute ? null : pending !== null ? (
                <div className="bank-approve">
                  <button className="bank-button bank-button-secondary" type="button" onClick={() => {
                    if (pending >= 0) setLogs((items) => [...items, "Оператор отменил оформление"]);
                    setPending(null);
                  }}>{t("Отмена")}</button>
                  <button className="bank-button bank-button-primary" type="button" disabled={busy || !verified} onClick={approve}>{t("Подтвердить спор")}</button>
                </div>
              ) : (
                <button className="bank-button bank-button-primary bank-dispute-button" type="button"
                  disabled={busy || !verified} onClick={() => setPending(-1)}>
                  {t("Оформить спор")} <ArrowRight size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          </form>
        </section>

        <aside className="bank-guide" aria-label={t("Как работает сценарий")}>
          <p className="bank-label">{t("Сценарий ShadowOps")}</p>
          <ol>
            <li data-state="done"><Check size={14} aria-hidden="true" /> {t("Обращение выбрано")}</li>
            <li data-state={verified ? "done" : "active"}>{verified && <Check size={14} aria-hidden="true" />} {t("Сверка платежа")}</li>
            <li data-state={dispute ? "done" : verified ? "active" : "next"}>{dispute && <Check size={14} aria-hidden="true" />} {t("Решение оператора")}</li>
          </ol>
          <a href="#overview">{t("Как обучили сценарий")} <ArrowRight size={15} aria-hidden="true" /></a>
        </aside>
      </div>
      {logs.length > 0 && (
        <details className="bank-scenario-history">
          <summary>{t("Ход сценария")} · {selected.id}</summary>
          <ol>{logs.map((line, index) => <li key={index}>{localizeNotice(locale, line)}</li>)}</ol>
        </details>
      )}
    </>
  );
}

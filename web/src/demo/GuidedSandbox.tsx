import { useEffect, useRef, useState } from "react";
import { Check, CircleHelp, Info, Play } from "lucide-react";
import type { Archive } from "./archive";
import {
  createDispute, money, requests, transactions, validateTransaction,
  type Dispute, type Request, type Transaction,
} from "./syntheticBank";

const firstRequest = requests[1];
const orderedRequests = [firstRequest, ...requests.filter((request) => request !== firstRequest)];
const requestMessages: Record<string, string> = {
  "REQ-1002": "Мой заказ в Harbor Books отменили, но платёж от 7 октября всё ещё в выписке. Прошу проверить списание и оформить спор.",
  "REQ-1001": "В выписке есть платёж в Northstar Supplies от 6 октября. Я не узнаю эту покупку. Прошу проверить списание и оформить спор.",
  "REQ-1003": "Хочу оспорить платёж на $75.00 с номером TXN-99999. Прошу проверить, есть ли такая транзакция в реестре.",
};

function Avatar({ name }: { name: string }) {
  const initials = name.split(" ").map((part) => part[0]).join("");
  return <span className="bank-avatar" aria-hidden="true">{initials}</span>;
}

function RequestStatus({ dispute }: { dispute?: Dispute }) {
  return <span className={dispute ? "bank-status bank-status-success" : "bank-status"}>
    {dispute ? "Спор оформлен" : "На проверке"}
  </span>;
}

export default function GuidedSandbox({
  archive,
  page,
}: {
  archive: Archive | null;
  page: "interactive" | "transactions";
}) {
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
  const dispute = disputes.find((item) => item.requestId === selected.id);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function selectRequest(request: Request) {
    if (busy || pending !== null || request.id === selected.id) return;
    setSelected(request);
    setValue(request.transactionId);
    setTransaction(undefined);
    setChecked(false);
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
    if (pending === null || busy) return;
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
      <section className="bank-panel">
        <h2 className="bank-panel-title">Реестр платежей</h2>
        <div className="bank-table-scroll">
          <table className="bank-table">
            <thead><tr><th>Транзакция</th><th>Получатель</th><th>Клиент</th><th>Дата</th><th>Сумма</th></tr></thead>
            <tbody>
              {transactions.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.id}</th>
                  <td>{item.merchant}</td>
                  <td>{item.customerId}</td>
                  <td><time dateTime={item.date}>{item.date.split("-").reverse().join(".")}</time></td>
                  <td className="bank-amount">{money(item.amountCents, item.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  return (
    <>
      <div className="bank-workspace">
        <section className="bank-panel bank-request-list">
          <h2 className="bank-panel-title">Обращения</h2>
          <div className="bank-table-scroll">
            <table className="bank-table bank-request-table">
              <thead><tr><th>Клиент</th><th>Идентификатор</th><th>Сумма</th><th>Статус</th></tr></thead>
              <tbody>
                {orderedRequests.map((request) => {
                  const current = request.id === selected.id;
                  return (
                    <tr className={current ? "bank-row-selected" : undefined} key={request.id}>
                      <th scope="row">
                        <button
                          className="bank-row-button"
                          type="button"
                          aria-pressed={current}
                          disabled={busy || pending !== null}
                          onClick={() => selectRequest(request)}
                        >
                          <Avatar name={request.name} />
                          {request.name}
                        </button>
                      </th>
                      <td className="bank-request-id">{request.id}</td>
                      <td className="bank-amount">{money(request.amountCents, request.currency)}</td>
                      <td><RequestStatus dispute={disputes.find((item) => item.requestId === request.id)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="bank-panel bank-request-detail">
          <h2 className="bank-panel-title">Детали обращения</h2>
          <div className="bank-detail-body">
            <header className="bank-customer">
              <Avatar name={selected.name} />
              <h3>{selected.name}</h3>
              <RequestStatus dispute={dispute} />
            </header>
            <p className="bank-customer-message">{requestMessages[selected.id] ?? selected.message}</p>
            <form
              className="bank-detail-form"
              onSubmit={(event) => {
                event.preventDefault();
                checkPayment();
              }}
            >
              <dl className="bank-detail-facts">
                <div><dt>ID клиента</dt><dd>{selected.customerId}</dd></div>
                <div>
                  <dt><label htmlFor="bank-payment-id">Транзакция</label></dt>
                  <dd>
                    <input
                      id="bank-payment-id"
                      value={value}
                      maxLength={25}
                      disabled={busy || pending !== null || !!dispute}
                      onChange={(event) => {
                        setValue(event.target.value);
                        setTransaction(undefined);
                        setChecked(false);
                        setIssue("");
                        setProgress("");
                      }}
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </dd>
                </div>
                <div><dt>Валюта</dt><dd>{selected.currency}</dd></div>
                <div><dt>Сумма</dt><dd>{money(selected.amountCents, selected.currency)}</dd></div>
              </dl>
              {issue && <p className="bank-inline-error" role="alert">{issue}</p>}
              {checked && transaction && !dispute && (
                <p className="bank-verified" role="status"><Check size={17} aria-hidden="true" /> Платёж найден · {transaction.merchant} · данные совпадают</p>
              )}
              {progress && <p className="bank-progress" role="status">{progress}</p>}
              {dispute ? (
                <div className="bank-confirmed" role="status"><Check size={20} aria-hidden="true" /><div><strong>Тестовый спор {dispute.id} оформлен</strong><p>{dispute.transactionId} · {money(dispute.amountCents, dispute.currency)} {dispute.currency}</p></div></div>
              ) : pending !== null ? (
                <div className="bank-approve">
                  <p>Сверьте данные выше и подтвердите оформление тестового спора.</p>
                  <button className="bank-button bank-button-primary" type="button" onClick={approve}>Подтвердить спор</button>
                  <button className="bank-button bank-button-secondary" type="button" onClick={() => setPending(null)}>Отмена</button>
                </div>
              ) : (
                <div className="bank-detail-actions">
                  <button className="bank-button bank-button-primary" type="submit" disabled={busy || !value.trim()}>Найти платёж</button>
                  <button className="bank-button bank-button-secondary bank-dispute-button" type="button" disabled={busy || !checked} onClick={() => setPending(-1)}>
                    <span className="bank-step-icon" aria-hidden="true">2</span> Оформить спор
                  </button>
                </div>
              )}
            </form>
          </div>
        </section>
      </div>
      <div className="bank-workspace-note">
        <span><Info size={20} aria-hidden="true" /> Демо использует синтетические данные.</span>
        <button
          className="bank-quiet-button"
          type="button"
          disabled={busy || pending !== null || !archive || !!dispute || !value.trim()}
          onClick={() => void runScenario()}
        >
          <Play size={15} aria-hidden="true" /> Запустить сценарий
        </button>
      </div>
      {logs.length > 0 && (
        <details className="bank-panel bank-scenario-history">
          <summary><CircleHelp size={18} aria-hidden="true" /> Ход сценария</summary>
          <ol>{logs.map((line, index) => <li key={index}>{line}</li>)}</ol>
        </details>
      )}
    </>
  );
}

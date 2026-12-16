import { FileDown } from "lucide-react";
import { SkillReview } from "../components/SkillReview";
import { JsonView, Panel } from "../components/ui";
import type { Archive } from "./archive";
import { dateLocale, localize, type DemoLocale } from "./locale";

export const evidencePages = [
  { id: "interactive", label: "Споры по платежам" },
  { id: "overview", label: "Обзор" },
  { id: "demonstration", label: "Запись действий" },
  { id: "skill", label: "Черновик ИИ" },
  { id: "review", label: "Ручная проверка" },
  { id: "replay", label: "Результат" },
  { id: "limitations", label: "О демо" },
] as const;

type EvidencePage = Exclude<(typeof evidencePages)[number]["id"], "interactive">;

const outcomeLabels = {
  case_id: "Номер спора",
  customer: "Клиент",
  customer_id: "ID клиента",
  transaction_id: "Транзакция",
  amount: "Сумма",
  currency: "Валюта",
} as const;

export function ArchiveEvidence({ page, archive, locale }: { page: EvidencePage; archive: Archive; locale: DemoLocale }) {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const dateTime = (value: string) => new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: "medium", timeStyle: "medium",
  }).format(new Date(value));
  const { outcome, replay } = archive;
  const corrected = archive.confirmed_skill.skill.steps.find((step) => step.source_event_id === 31);
  const original = archive.draft.skill.steps.find((step) => step.source_event_id === 31);
  const tabs = evidencePages.filter((item) => item.id !== "interactive");

  return (
    <div className="bank-archive feature-stack">
      <nav className="bank-archive-nav" aria-label={t("История демо")}>
        {tabs.map((item) => (
          <a key={item.id} href={"#" + item.id} aria-current={page === item.id ? "page" : undefined}>
            {t(item.label)}
          </a>
        ))}
      </nav>

      {page === "overview" && (
        <Panel title={t("Как ShadowOps научился оформлять спор")}>
          <div className="panel-body">
            <p>{locale === "ru"
              ? `Оператор показал процесс в тестовом банке. Модель ${archive.draft.model} предложила сценарий, оператор проверил его, и локальный запуск оформил спор ${outcome.case_id}.`
              : `An operator demonstrated the task in a sample bank. ${archive.draft.model} drafted a workflow, the operator reviewed it, and a local run created dispute ${outcome.case_id}.`}</p>
            <dl className="bank-archive-metrics">
              <div><dt>{t("Записанные действия")}</dt><dd>{archive.events.length}</dd></div>
              <div><dt>{t("Шаги сценария")}</dt><dd>{archive.confirmed_skill.skill.steps.length}</dd></div>
              <div><dt>{t("Попытки при запуске")}</dt><dd>{replay.results.length}</dd></div>
              <div><dt>{t("Проверенный результат")}</dt><dd>{outcome.case_id}</dd></div>
            </dl>
            <a className="bank-button bank-button-primary" href="#replay">{t("Посмотреть результат")}</a>
          </div>
        </Panel>
      )}

      {page === "demonstration" && (
        <Panel title={t("Исходная запись")} subtitle={archive.provenance.session_id}>
          <div className="panel-body">
            <ol className="event-timeline">
              {archive.events.map((event) => (
                <li className="event-row" key={event.id}>
                  <div className="event-content">
                    <div className="event-top">
                      <strong>{locale === "ru" ? `Событие №${event.id}` : `Event ${event.id}`}</strong>
                      <span className="badge">{event.action}</span>
                      <time>{dateTime(event.timestamp)}</time>
                    </div>
                    <h3 lang="en">{event.target.label || event.target.tag || "Navigation"}</h3>
                    {event.value !== undefined && <p>{t("Введённое значение")}: <code>{event.value}</code></p>}
                    {event.checked !== undefined && <p>{t("Состояние флажка")}: <code>{String(event.checked)}</code></p>}
                    <details><summary>{t("Адрес и исходные данные события")}</summary><JsonView value={event} /></details>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Panel>
      )}

      {page === "skill" && (
        <Panel title={t("Исходный черновик модели")} subtitle={archive.draft.model + " · " + archive.draft.id}>
          <div className="panel-body">
            <p>{locale === "ru" ? <>Модель выделила <code>transaction_id</code> как параметр, который оператор вводит перед запуском. В черновике сохранилась неточная формулировка шага с флажком.</> : <>The model identified <code>transaction_id</code> as a parameter the operator provides before replay. The draft described the checkbox step incorrectly.</>}</p>
            <div lang="en"><SkillReview skill={archive.draft.skill} readOnly /></div>
          </div>
        </Panel>
      )}

      {page === "review" && (
        <Panel title={t("Подтверждённый сценарий")} subtitle={archive.confirmed_skill.id}>
          <div className="panel-body">
            <p>{locale === "ru"
              ? `Оператор утвердил сценарий ${dateTime(archive.confirmed_skill.confirmed_at)}. На событии №31 он уточнил, что снятие флажка отменяет подтверждение проверки.`
              : `The operator approved the workflow on ${dateTime(archive.confirmed_skill.confirmed_at)}. In event 31, they clarified that clearing the checkbox withdraws verification.`}</p>
            <p>{t("В черновике")} <span lang="en">{original?.description}</span></p>
            <p>{t("После проверки")} <strong lang="en">{corrected?.description}</strong></p>
            <details><summary>{t("Подтверждение результата оператором")}</summary><blockquote lang="en">{archive.verification.human_confirmation.statement}</blockquote><JsonView value={archive.verification} /></details>
            <div lang="en"><SkillReview skill={archive.confirmed_skill.skill} readOnly /></div>
          </div>
        </Panel>
      )}

      {page === "replay" && (
        <div className="feature-stack">
          <Panel title={(locale === "ru" ? "Проверенный спор " : "Verified dispute ") + outcome.case_id} subtitle={replay.id}>
            <div className="panel-body">
              <p>{locale === "ru"
                ? "При архивном запуске совпали ID клиента, номер транзакции, сумма и валюта. Оператор проверил итог на экране."
                : "The archive shows a matching customer ID, transaction ID, amount and currency. The operator verified the outcome on screen."}</p>
              <dl className="bank-detail-facts">
                {Object.entries(outcomeLabels).map(([key, label]) => (
                  <div key={key}><dt>{t(label)}</dt><dd>{outcome[key as keyof typeof outcome]}</dd></div>
                ))}
              </dl>
              <figure className="archive-evidence">
                <img src={archive.screenshots.confirmation} alt={(locale === "ru" ? "Снимок подтверждения спора " : "Screenshot confirming dispute ") + outcome.case_id} />
                <figcaption>{t("Снимок предыдущего локального запуска с тестовыми данными.")}</figcaption>
              </figure>
              <details>
                <summary>{t("Снимок до подтверждения спора")}</summary>
                <figure className="archive-evidence"><img src={archive.screenshots.before_dispute} alt={t("Сверка клиента и транзакции до подтверждения")} loading="lazy" /></figure>
              </details>
              <details>
                <summary>{t("Параметры и выбранный клиент")}</summary>
                <JsonView value={{ parameters: replay.parameters, context_selection: replay.context_selection }} />
              </details>
            </div>
          </Panel>
          <Panel title={t("Ход архивного запуска")}>
            <div className="panel-body">
              <ol className="replay-timeline">
                {replay.results.map((result, index) => (
                  <li className="review-card" key={index}>
                    <div className="review-card-heading"><strong>{locale === "ru" ? "Шаг" : "Step"} {result.step} · {result.action}</strong><span className="badge">{result.status}</span></div>
                    <p lang="en">{result.detail}</p>
                    <span className="small muted">{dateTime(result.timestamp)}{result.source_event_id && (locale === "ru" ? " · Событие №" : " · Event ") + result.source_event_id}</span>
                  </li>
                ))}
              </ol>
            </div>
          </Panel>
        </div>
      )}

      {page === "limitations" && (
        <Panel title={t("Данные и действия в демо")}>
          <div className="panel-body">
            <p>{locale === "ru" ? "Все клиенты, платежи и споры вымышлены. Изменения сохраняются в открытой вкладке и сбрасываются после обновления страницы." : "All customers, payments and disputes are fictional. Changes stay in this tab and reset when you reload."}</p>
            <p>{locale === "ru" ? "История хранит исходную запись, черновик модели, правки оператора и итог предыдущего локального запуска. В песочнице сценарий воспроизводится на тестовых данных." : "The archive preserves the original recording, model draft, operator corrections and the earlier local result. The sandbox replays the workflow with sample data."}</p>
            <details><summary>{t("Дата и контрольные суммы исходных файлов")}</summary><JsonView value={archive.provenance} /></details>
            <a className="bank-button bank-button-secondary" href="/demo/archive.json" download><FileDown size={17} /> {t("Скачать архив JSON")}</a>
          </div>
        </Panel>
      )}
    </div>
  );
}

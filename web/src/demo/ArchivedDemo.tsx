import { useEffect, useRef, useState } from "react";
import { Clock3, CreditCard, MessageSquare } from "lucide-react";
import { ErrorNotice, Loading } from "../components/ui";
import { archiveSchema, type Archive } from "./archive";
import { ArchiveEvidence, evidencePages } from "./ArchiveEvidence";
import DemoChat from "./DemoChat";
import GuidedSandbox from "./GuidedSandbox";
import "./bank.css";

const navigation = [
  { id: "interactive", label: "Споры по платежам", icon: MessageSquare },
  { id: "transactions", label: "Транзакции", icon: CreditCard },
  { id: "overview", label: "История демо", icon: Clock3 },
] as const;

const headings = {
  interactive: {
    title: "Споры по платежам",
    description: "Выберите обращение, сверьте платёж и оформите спор.",
  },
  transactions: {
    title: "Транзакции",
    description: "Платежи из тестового реестра ShadowBank.",
  },
  overview: {
    title: "История демо",
    description: "Запись обучения и результат предыдущего запуска ShadowOps.",
  },
};

type Page = keyof typeof headings | (typeof evidencePages)[number]["id"];

function readPage(): Page {
  const hash = window.location.hash.slice(1);
  if (hash === "transactions") return hash;
  return evidencePages.find((page) => page.id === hash)?.id ?? "interactive";
}

export default function ArchivedDemo() {
  const [page, setPage] = useState<Page>(readPage);
  const [archive, setArchive] = useState<Archive | null>(null);
  const [error, setError] = useState("");
  const main = useRef<HTMLElement>(null);
  const historical = page !== "interactive" && page !== "transactions";
  const heading = headings[historical ? "overview" : page];

  useEffect(() => {
    const update = () => setPage(readPage());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadArchive() {
      try {
        const response = await fetch("/demo/archive.json", { signal: controller.signal });
        if (!response.ok) throw new Error("Архив сейчас недоступен.");
        const result = archiveSchema.parse(await response.json());
        if (!controller.signal.aborted) setArchive(result);
      } catch {
        if (!controller.signal.aborted) setError("Не удалось загрузить архив демо. Обновите страницу.");
      }
    }
    void loadArchive();
    return () => controller.abort();
  }, []);

  return (
    <div className="shadow-bank" lang="ru">
      <a
        className="skip-link"
        href="#bank-main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        К основному содержанию
      </a>
      <aside className="bank-sidebar">
        <a className="bank-brand" href="#interactive">
          <span className="bank-mark" aria-hidden="true"><i /><i /><i /><i /><i /></span>
          ShadowBank
        </a>
        <nav aria-label="Разделы банка">
          {navigation.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={(id === "overview" ? historical : page === id) ? "page" : undefined}
            >
              <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <div className="bank-main">
        <header className="bank-topbar">
          <span>Рабочее пространство</span>
          <span>Демо · тестовые данные</span>
        </header>
        <main className="bank-content" id="bank-main" ref={main} tabIndex={-1}>
          <header className="bank-heading">
            <h1>{heading.title}</h1>
            <p>{heading.description}</p>
          </header>
          {error && historical ? (
            <ErrorNotice title="Ошибка загрузки" message={error} />
          ) : historical && !archive ? (
            <Loading>Загружаем историю…</Loading>
          ) : null}
          <div hidden={historical}>
            <GuidedSandbox archive={archive} page={page === "transactions" ? "transactions" : "interactive"} />
          </div>
          {historical && archive && <ArchiveEvidence page={page} archive={archive} />}
        </main>
      </div>
      <DemoChat />
    </div>
  );
}

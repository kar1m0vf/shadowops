import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Clock3, CreditCard, MessageSquare } from "lucide-react";
import { ErrorNotice, Loading } from "../components/ui";
import { archiveSchema, type Archive } from "./archive";
import { ArchiveEvidence, evidencePages } from "./ArchiveEvidence";
import DemoChat from "./DemoChat";
import GuidedSandbox from "./GuidedSandbox";
import "@fontsource-variable/manrope";
import "./bank.css";

const navigation = [
  { id: "interactive", label: "Споры по платежам", short: "Споры", icon: MessageSquare },
  { id: "transactions", label: "Транзакции", short: "Транзакции", icon: CreditCard },
  { id: "overview", label: "История демо", short: "История", icon: Clock3 },
] as const;

type Page = (typeof navigation)[number]["id"] | (typeof evidencePages)[number]["id"];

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

  useEffect(() => {
    const update = () => {
      setPage(readPage());
      window.scrollTo(0, 0);
    };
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
      <a className="skip-link" href="#bank-main" onClick={(event) => {
        event.preventDefault();
        main.current?.focus();
      }}>
        К основному содержанию
      </a>
      <header className="bank-topbar">
        <a className="bank-brand" href="#interactive" aria-label="ShadowOps">
          <span className="bank-mark" aria-hidden="true"><i /><i /><i /></span>
          ShadowOps
        </a>
        <span className="bank-product"><b>ShadowBank</b><span> / </span>Демо</span>
        <nav aria-label="Разделы банка">
          {navigation.map(({ id, label, short, icon: Icon }) => (
            <a key={id} href={"#" + id} aria-label={label}
              aria-current={(id === "overview" ? historical : page === id) ? "page" : undefined}>
              <Icon size={17} strokeWidth={1.6} aria-hidden="true" />
              <span className="bank-nav-full">{label}</span>
              <span className="bank-nav-short">{short}</span>
            </a>
          ))}
        </nav>
        <DemoChat />
      </header>
      <main className="bank-content" id="bank-main" ref={main} tabIndex={-1}>
        {/* Keep the in-memory queue mounted when viewing the read-only archive. */}
        <div hidden={historical}>
          <GuidedSandbox archive={archive} archiveError={error}
            page={page === "transactions" ? "transactions" : "interactive"} />
        </div>
        {historical && (
          <>
            <header className="bank-heading">
              <div>
                <h1>История демо</h1>
                <p>От записи действий оператора до результата предыдущего запуска ShadowOps.</p>
              </div>
            </header>
            {error ? <ErrorNotice title="Ошибка загрузки" message={error} />
              : archive ? <ArchiveEvidence page={page} archive={archive} />
              : <Loading>Загружаем историю…</Loading>}
          </>
        )}
      </main>
      <footer className="bank-foot">
        <span>Все данные вымышлены. Изменения сбрасываются при перезагрузке.</span>
        <a href="#limitations">О демо <ArrowUpRight size={15} aria-hidden="true" /></a>
      </footer>
    </div>
  );
}

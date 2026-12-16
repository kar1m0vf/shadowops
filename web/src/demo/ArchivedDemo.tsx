import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Clock3, CreditCard, MessageSquare } from "lucide-react";
import { ErrorNotice, Loading } from "../components/ui";
import { archiveSchema, type Archive } from "./archive";
import { ArchiveEvidence, evidencePages } from "./ArchiveEvidence";
import DemoChat, { type DemoChatHandle } from "./DemoChat";
import type { DemoChatView } from "./demo-chat-protocol";
import GuidedSandbox from "./GuidedSandbox";
import "@fontsource-variable/manrope";
import "./bank.css";
import { initialDemoLocale, localize, storeDemoLocale, updateDemoPageLanguage, writeDemoLocaleUrl, type DemoLocale } from "./locale";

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
  const [locale, setLocale] = useState(initialDemoLocale);
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const [page, setPage] = useState<Page>(readPage);
  const [archive, setArchive] = useState<Archive | null>(null);
  const [error, setError] = useState("");
  const main = useRef<HTMLElement>(null);
  const chat = useRef<DemoChatHandle>(null);
  const [caseView, setCaseView] = useState<DemoChatView>();
  const view = page === "interactive" ? caseView : undefined;
  const askCase = useCallback((trigger: HTMLButtonElement) => chat.current?.open(trigger), []);
  const historical = page !== "interactive" && page !== "transactions";

  useEffect(() => {
    updateDemoPageLanguage(locale);
  }, [locale]);

  function selectLanguage(lang: DemoLocale) {
    storeDemoLocale(lang);
    writeDemoLocaleUrl(lang);
    setLocale(lang);
  }

  useEffect(() => {
    const updateLocation = () => {
      setLocale(initialDemoLocale());
      setPage(readPage());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", updateLocation);
    window.addEventListener("popstate", updateLocation);
    return () => {
      window.removeEventListener("hashchange", updateLocation);
      window.removeEventListener("popstate", updateLocation);
    };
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
    <div className="shadow-bank" lang={locale}>
      <a className="skip-link" href="#bank-main" onClick={(event) => {
        event.preventDefault();
        main.current?.focus();
      }}>
        {t("К основному содержанию")}
      </a>
      <header className="bank-topbar">
        <a className="bank-brand" href="#interactive" aria-label="ShadowOps">
          <span className="bank-mark" aria-hidden="true"><i /><i /><i /></span>
          ShadowOps
        </a>
        <span className="bank-product"><b>ShadowBank</b><span> / </span>{t("Демо")}</span>
        <nav aria-label={t("Разделы банка")}>
          {navigation.map(({ id, label, short, icon: Icon }) => (
            <a key={id} href={"#" + id} aria-label={t(label)}
              aria-current={(id === "overview" ? historical : page === id) ? "page" : undefined}>
              <Icon size={17} strokeWidth={1.6} aria-hidden="true" />
              <span className="bank-nav-full">{t(label)}</span>
              <span className="bank-nav-short">{t(short)}</span>
            </a>
          ))}
        </nav>
        <div className="bank-tools">
          <div className="bank-languages" role="group" aria-label={t("Язык интерфейса")}>
            {(["en", "ru"] as const).map((lang) => (
              <button key={lang} lang={lang} aria-label={lang === "en" ? "English" : "Русский"}
                type="button" aria-pressed={locale === lang} onClick={() => selectLanguage(lang)}>
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
          {/* Never carry a conversation into a different case, page or language. */}
          <DemoChat key={`${locale}:${page}:${view?.requestId ?? ""}`}
            ref={chat} locale={locale} view={view} />
        </div>
      </header>
      <main className="bank-content" id="bank-main" ref={main} tabIndex={-1}>
        {/* Keep the in-memory queue mounted when viewing the read-only archive. */}
        <div hidden={historical}>
          <GuidedSandbox locale={locale} archive={archive} archiveError={error}
            onAskCase={askCase} onViewChange={setCaseView}
            page={page === "transactions" ? "transactions" : "interactive"} />
        </div>
        {historical && (
          <>
            <header className="bank-heading">
              <div>
                <h1>{t("История демо")}</h1>
                <p>{t("От записи действий оператора до результата предыдущего запуска ShadowOps.")}</p>
              </div>
            </header>
            {error ? <ErrorNotice title={t("Ошибка загрузки")} message={t("Не удалось загрузить архив демо. Обновите страницу.")} />
              : archive ? <ArchiveEvidence locale={locale} page={page} archive={archive} />
              : <Loading>{t("Загружаем историю…")}</Loading>}
          </>
        )}
      </main>
      <footer className="bank-foot">
        <span>{t("Все данные вымышлены. Изменения сбрасываются при перезагрузке.")}</span>
        <a href="#limitations">{t("О демо")} <ArrowUpRight size={15} aria-hidden="true" /></a>
      </footer>
    </div>
  );
}

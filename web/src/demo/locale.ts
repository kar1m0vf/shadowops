/** Presentation locale only; the simulation and chat protocol have no locale dependency. */
export type DemoLocale = "en" | "ru";
const storageKey = "shadowops-demo-language";
const languageFrom = (value: string | null): DemoLocale | undefined =>
  value === "en" || value === "ru" ? value : undefined;

export function initialDemoLocale(): DemoLocale {
  const explicit = languageFrom(new URLSearchParams(window.location.search).get("lang"));
  if (explicit) return explicit;
  try {
    return languageFrom(window.localStorage.getItem(storageKey)) ?? "en";
  } catch {
    return "en";
  }
}

export function updateDemoPageLanguage(locale: DemoLocale) {
  document.documentElement.lang = locale;
  document.title = locale === "ru" ? "ShadowOps · ShadowBank · Демо" : "ShadowOps · ShadowBank Demo";
}

export function storeDemoLocale(locale: DemoLocale) {
  try {
    window.localStorage.setItem(storageKey, locale);
  } catch {
    // A private or restricted embed can still use the URL preference.
  }
}

export function writeDemoLocaleUrl(locale: DemoLocale) {
  const url = new URL(window.location.href);
  url.searchParams.set("lang", locale);
  window.history.replaceState(window.history.state, "", url);
}

export function dateLocale(locale: DemoLocale) {
  return locale === "en" ? "en-GB" : "ru-RU";
}

const copy = {
  "Демо": "Demo",
  "Загружаем ShadowBank…": "Loading ShadowBank…",
  "Споры по платежам": "Payment disputes",
  "Споры": "Disputes",
  "Транзакции": "Transactions",
  "История демо": "Demo history",
  "История": "History",
  "Архив сейчас недоступен.": "The archive is currently unavailable.",
  "Не удалось загрузить архив демо. Обновите страницу.": "Could not load the demo archive. Reload the page to try again.",
  "К основному содержанию": "Skip to main content",
  "Разделы банка": "Bank sections",
  "Язык интерфейса": "Interface language",
  "От записи действий оператора до результата предыдущего запуска ShadowOps.": "From the operator’s recording to the result of an earlier ShadowOps run.",
  "Ошибка загрузки": "Could not load the archive",
  "Загружаем историю…": "Loading the archive…",
  "Все данные вымышлены. Изменения сбрасываются при перезагрузке.": "All data is fictional. Reloading resets changes.",
  "О демо": "About the demo",
  "На проверке": "In review",
  "Спор оформлен": "Dispute created",
  "Реестр тестовых платежей ShadowBank.": "ShadowBank’s sample payments register.",
  "К обращениям": "Back to disputes",
  "Реестр платежей": "Payment register",
  "Транзакция": "Transaction",
  "Получатель": "Merchant",
  "Клиент": "Customer",
  "Дата": "Date",
  "Сумма": "Amount",
  "Тестовые данные. Сверьте платёж вручную или запустите сценарий.": "Sample data. Verify a payment manually or run the workflow.",
  "Выполняется…": "Running…",
  "Запустить сценарий": "Run workflow",
  "Можно сверить платёж вручную.": "You can still verify the payment manually.",
  "Очередь обращений": "Dispute requests",
  "ID клиента": "Customer ID",
  "Валюта": "Currency",
  "Найти платёж": "Find payment",
  "Номер транзакции": "Transaction ID",
  "Открыть реестр": "Open the register",
  "Платёж найден": "Payment found",
  "Сверка с реестром": "Check against the register",
  "Проверим номер транзакции, клиента, сумму и валюту по тестовым данным.": "Check the transaction ID, customer, amount and currency against sample records.",
  "Оформить спор": "Create dispute",
  "Данные совпадают. Для оформления нужно ваше подтверждение.": "The details match. You must confirm before creating the dispute.",
  "Доступно после успешной сверки платежа.": "Available once the payment is verified.",
  "Отмена": "Cancel",
  "Подтвердить спор": "Confirm dispute",
  "Как работает сценарий": "Workflow progress",
  "Сценарий ShadowOps": "ShadowOps workflow",
  "Обращение выбрано": "Request selected",
  "Сверка платежа": "Payment verification",
  "Решение оператора": "Operator decision",
  "Как обучили сценарий": "How the workflow was taught",
  "Ход сценария": "Workflow log",
  "Транзакция не найдена. Проверьте номер платежа.": "Transaction not found. Check the transaction ID.",
  "Платёж не совпадает с данными обращения. Спор оформить нельзя.": "The payment does not match this request. A dispute cannot be created.",
  "Не удалось сверить платёж.": "Could not verify the payment.",
  "Открыто рабочее пространство": "Opened the workspace",
  "Детали платежа сверены": "Verified payment details",
  "Отметка проверки снята": "Cleared the verification check",
  "Платёж найден и совпадает с обращением": "Found the payment and matched it to the request",
  "Ожидается подтверждение": "Waiting for operator confirmation",
  "Спор доступен в списке обращений": "Dispute available in the request list",
  "Сценарий остановился на неизвестном шаге.": "The workflow stopped at an unknown step.",
  "Сценарий приостановлен.": "The workflow paused.",
  "Оператор отменил оформление": "Operator cancelled the dispute",
  "Не удалось оформить спор. Проверьте данные платежа.": "Could not create the dispute. Check the payment details.",
  "Чат с ИИ": "AI chat",
  "Помощь с демо ShadowBank": "Help with the ShadowBank demo",
  "Начать новый диалог": "Start a new chat",
  "Новый диалог": "New chat",
  "Закрыть чат": "Close chat",
  "В этом превью чат с ИИ отключён. Ниже справка по демо.": "AI chat is off in this preview. You can still read the demo help below.",
  "Как оформить спор по платежу?": "How do I dispute a payment?",
  "Что за платёж у Сэма?": "What is Sam’s payment?",
  "Какая сумма?": "What is the amount?",
  "Когда прошёл платёж?": "When was the payment made?",
  "У кого сумма больше?": "Which payment was larger?",
  "Когда прошли эти платежи?": "When were these payments made?",
  "Выберите клиента и нажмите «Найти платёж». Если данные совпадут, нажмите «Оформить спор» и проверьте сумму перед подтверждением.": "Select a customer and choose Find payment. If the details match, choose Create dispute and check the amount before confirming.",
  "Что делает сценарий?": "What does the workflow do?",
  "ShadowOps повторяет действия из записи на тестовых данных. Перед оформлением спора он ждёт вашего решения.": "ShadowOps repeats the recorded steps using sample data. It waits for your approval before creating a dispute.",
  "Сообщения": "Messages",
  "Спросите о платеже или о том, как оформить спор. Можно уточнить детали следующим сообщением.": "Ask about a sample payment or how to open a dispute. You can follow up to clarify the details.",
  "Модель готовит ответ…": "Preparing a reply…",
  "Вопрос об учебном банке": "Question about the sample bank",
  "Задайте вопрос…": "Ask a question…",
  "Отправить вопрос": "Send question",
  "ИИ отвечает по учебным данным. Не вводите личные сведения.": "AI answers using fictional data. Do not enter personal information.",
  "Сейчас чат недоступен. Попробуйте чуть позже.": "Chat is unavailable. Please try again shortly.",
  "Не удалось прочитать ответ модели. Попробуйте ещё раз.": "Could not read the reply. Please try again.",
  "Модель не успела ответить. Попробуйте ещё раз.": "The reply timed out. Please try again.",
  "Не удалось связаться с чатом. Проверьте подключение.": "Could not connect to chat. Check your connection.",
  "Не удалось получить ответ. Попробуйте позже.": "Could not get a reply. Please try again later.",
  "Откройте чат на странице ShadowBank.": "Open the chat from the ShadowBank page.",
  "Отправьте текст вопроса в формате JSON.": "Send the question as JSON.",
  "Введите вопрос.": "Enter a question.",
  "Сообщение слишком длинное.": "Your message is too long.",
  "Не удалось прочитать сообщение.": "Could not read your message.",
  "Не удалось прочитать контекст диалога. Начните новый диалог.": "Could not read the conversation context. Start a new chat.",
  "Введите вопрос длиной до 600 символов.": "Enter a question of up to 600 characters.",
  "Уберите персональные данные и повторите вопрос.": "Remove personal information and resend the question.",
  "Чат занят. Попробуйте через несколько секунд.": "Chat is busy. Try again in a few seconds.",
  "Чат временно недоступен. Попробуйте позже.": "Chat is temporarily unavailable. Try again later.",
  "Обзор": "Overview",
  "Запись действий": "Recording",
  "Черновик ИИ": "AI draft",
  "Ручная проверка": "Human review",
  "Результат": "Outcome",
  "Номер спора": "Dispute ID",
  "Как ShadowOps научился оформлять спор": "How ShadowOps learned to create a dispute",
  "Записанные действия": "Recorded actions",
  "Шаги сценария": "Workflow steps",
  "Попытки при запуске": "Replay attempts",
  "Проверенный результат": "Verified outcome",
  "Посмотреть результат": "View outcome",
  "Исходная запись": "Original recording",
  "Введённое значение": "Input value",
  "Состояние флажка": "Checkbox state",
  "Адрес и исходные данные события": "URL and raw event data",
  "Исходный черновик модели": "Original model draft",
  "Подтверждённый сценарий": "Approved workflow",
  "В черновике": "Draft:",
  "После проверки": "After review:",
  "Подтверждение результата оператором": "Operator confirmation",
  "До и после подтверждения": "Before and after confirmation",
  "Новый запуск демо в текущем интерфейсе": "New demo run in the current interface",
  "Открыть снимок в новой вкладке": "Open screenshot in a new tab",
  "Открыть в галерее": "Open in gallery",
  "Закрыть": "Close",
  "Масштаб": "Image zoom",
  "Уменьшить": "Zoom out",
  "Увеличить": "Zoom in",
  "Вписать": "Fit",
  "Назад": "Previous",
  "Далее": "Next",
  "Листайте снимки влево или вправо.": "Swipe left or right to change screenshots.",
  "Увеличенный снимок. Прокручивайте или перетаскивайте его.": "Enlarged screenshot. Scroll or drag to explore.",
  "Не удалось загрузить снимок.": "Could not load this screenshot.",
  "До · Платёж проверен": "Before · Payment verified",
  "После · Спор SIM-1002 оформлен": "After · Dispute SIM-1002 created",
  "Платёж TXN-81002 найден. Сценарий ждёт подтверждения оператора.": "Payment TXN-81002 matched. The workflow is waiting for operator approval.",
  "Оператор подтвердил оформление тестового спора SIM-1002 по платежу TXN-81002.": "The operator approved opening sample dispute SIM-1002 for payment TXN-81002.",
  "Архив": "Archive",
  "Исходные архивные снимки (на английском)": "Original screenshots (in English)",
  "Архив · До подтверждения": "Archive · Before confirmation",
  "Архив · После подтверждения": "Archive · After confirmation",
  "Сверка клиента и транзакции до подтверждения": "Customer and transaction verification before confirmation",
  "Параметры и выбранный клиент": "Parameters and selected customer",
  "Ход архивного запуска": "Archived replay log",
  "Данные и действия в демо": "Demo data and actions",
  "Дата и контрольные суммы исходных файлов": "Date and original file checksums",
  "Скачать архив JSON": "Download the JSON archive",
} as const;

export function localize(locale: DemoLocale, key: keyof typeof copy): string {
  return locale === "en" ? copy[key] : key;
}

/** Localize generated UI notices without changing workflow records or the replay logic. */
export function localizeNotice(locale: DemoLocale, notice: string): string {
  if (locale === "ru") return notice;
  if (Object.prototype.hasOwnProperty.call(copy, notice)) return copy[notice as keyof typeof copy];
  const event = /^Событие №(\d+) · (.+)$/.exec(notice);
  if (event) return 'Event ' + event[1] + ' · ' + localizeNotice(locale, event[2]);
  if (notice.startsWith("Подставлен номер транзакции ")) return notice.replace("Подставлен номер транзакции ", "Entered transaction ID ");
  if (notice.startsWith("Открыто обращение ")) return notice.replace("Открыто обращение ", "Opened request ");
  if (notice.startsWith("Оператор подтвердил ")) return notice.replace("Оператор подтвердил ", "Operator confirmed ");
  return notice;
}

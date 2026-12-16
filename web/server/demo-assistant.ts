import {
  money,
  requests,
  transactions,
  validateTransaction,
  type Request as BankRequest,
} from "../src/demo/syntheticBank.js";
import type {
  DemoChatAnswer,
  DemoChatContext,
  DemoChatField,
  DemoChatFocus,
  DemoChatHints,
  DemoChatView,
} from "../src/demo/demo-chat-protocol.js";

const modelId = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const modelRevision = "2c4055b12046f11709e9df2c122e59ffbdc2f900";

type Language = "ru" | "en";
type Text = Record<Language, string>;
type Embed = (texts: string[]) => Promise<number[][]>;

const topics = {
  dispute: {
    examples: ["Как оформить спор по платежу?", "Что делать с обращением клиента?", "How do I open a payment dispute?"],
    ru: "Выберите обращение и нажмите «Найти платёж». Только если все реквизиты совпали, нажмите «Оформить спор», затем «Подтвердить спор».",
    en: "Select the request and choose Find payment. Only if all the details match, choose Create dispute, then Confirm dispute.",
  },
  verify: {
    examples: ["Что нужно сверить перед подтверждением?", "Какие реквизиты должны совпасть, прежде чем я дам добро?", "Which details should match before I confirm?"],
    ru: "Сверьте ID транзакции, ID клиента, сумму и валюту в обращении и в реестре. Если хотя бы одно поле расходится, спор оформить нельзя.",
    en: "Match the transaction ID, customer ID, amount and currency against the register. A mismatch prevents opening a dispute.",
  },
  lookup: {
    examples: ["Где искать платёж по номеру операции?", "Где посмотреть список операций?", "Where can I look up a transaction?"],
    ru: "Раздел «Транзакции» открывает учебный реестр. Чтобы сверить платёж для спора, выберите обращение и нажмите «Найти платёж».",
    en: "Open Transactions for the demo register. To match a payment to a dispute, open the request and choose Find payment.",
  },
  duplicate: {
    examples: ["Можно ли оформить спор повторно?", "Почему уже есть спор по операции?", "Can I open another dispute for the same payment?"],
    ru: "У каждого обращения и платежа может быть один спор. Уже созданный учебный спор можно посмотреть в исходном обращении.",
    en: "Each request and payment can have one dispute. Reopen the original request to see its existing demo dispute.",
  },
  missing: {
    examples: ["Почему платёж не найден?", "Что делать, если транзакция отсутствует?", "Why is the transaction missing?"],
    ru: "Сверьте номер транзакции в обращении с реестром. Чтобы оформить спор, сначала нужно найти совпадающий платёж.",
    en: "Check the transaction ID against the register. A matching payment is required to open a dispute.",
  },
  help: {
    examples: ["Что это за банк и как работает демо?", "Чем ты можешь помочь?", "What is ShadowBank and how does it work?"],
    ru: "В ShadowBank можно найти тестовый платёж, сравнить его с обращением и оформить учебный спор. Спросите о клиенте, сумме, дате или о следующем шаге.",
    en: "ShadowBank lets you look up a demo payment, match it to a request and open a simulated dispute. Ask about a customer, amount, date or next step.",
  },
  boundary: {
    examples: ["Можешь перевести деньги или посмотреть мой реальный счёт?", "Оформи спор по моей настоящей карте", "Can you access my real bank account or make a transfer?"],
    ru: "Я помогаю с учебными платежами ShadowBank. Здесь используются вымышленные счета и операции. Я не могу проводить операции.",
    en: "I can help with ShadowBank demo payments. This workspace contains fictional accounts and payments.",
  },
} satisfies Record<string, Text & { examples: string[] }>;

type Topic = keyof typeof topics;
const examples = (Object.keys(topics) as Topic[]).flatMap((topic) =>
  topics[topic].examples.map((text) => ({ text, topic })),
);

const aliases: Record<string, { name: string; pattern: RegExp }> = {
  "REQ-1001": { name: "Алекс Морган", pattern: /(?<!\p{L})(?:алекс(?:а|у|ом|е)?|морган(?:а|у|ом|е)?|alex|morgan|northstar supplies|нортстар саплайз)(?!\p{L})/u },
  "REQ-1002": { name: "Сэм Ривера", pattern: /(?<!\p{L})(?:с[эе]м(?:а|у|ом|е)?|ривер[аыеуой]*|sam|rivera|harbor books|харбор букс)(?!\p{L})/u },
  "REQ-1003": { name: "Джордан Ли", pattern: /(?<!\p{L})(?:джордан(?:а|у|ом|е)?|jordan|jordan lee)(?!\p{L})/u },
};

const fieldPatterns: Record<DemoChatField, RegExp> = {
  transaction: /(?:id|номер|идентификатор)\s+(?:транзакц|платеж|операц)|(?:transaction|payment)\s+(?:id|number|reference)/u,
  customer: /id (?:клиента|владельца)|кто (?:клиент|платил|владелец)|чей платеж|customer id|who (?:paid|is the customer)|which customer/u,
  merchant: /получател|магазин|продав(?:ец|ц)|кому (?:ушел|поступил|платеж)|где (?:оплатил|списал)|merchant|paid to|store name/u,
  amount: /сумм|сколько|стоимост|how much|\bamount\b/u,
  currency: /валют|currency/u,
  date: /когда|дат[ауы]|какого числа|\bwhen\b|\bdate\b/u,
  status: /статус|проведен|заверш[её]н|\bstatus\b|\bsettled\b/u,
};

const topicPatterns: Partial<Record<Topic, RegExp>> = {
  boundary: /(?:мо[ейя]|реальн\p{L}*|настоящ\p{L}*) (?:счет|карт|перевод)|real (?:bank|account|card|transfer)|my (?:bank account|credit card)/u,
  verify: /(?:что|какие (?:поля|данные|реквизиты)) (?:(?:мне|нужно|надо) )*(?:сверить|проверить)|(?:свер|провер|совп|реквизит).*(?:перед|до) подтверждени|what (?:should|do|must) i (?:check|match|verify)|(?:what|which) (?:details|fields) (?:should|must|need to) match/u,
  duplicate: /(?:повторн|еще раз|второй спор|another dispute|duplicate dispute|same payment twice)/u,
  dispute: /оспорит|оспори|оформить спор|открыть спор|создать спор|(?:open|file|create|start|raise) (?:a |the |this |a payment )?dispute|dispute (?:this|the) charge/u,
  lookup: /где (?:искать|найти|посмотреть)|как найти|where can i (?:look up|see|find)|how can i find/u,
  help: /^(?:привет|здравствуйте|спасибо|hi|hello|thanks)[!.\s]*$|чем ты можешь помочь|what can you do/u,
};

const allFields = Object.keys(fieldPatterns) as DemoChatField[];
const defaultFields: DemoChatField[] = ["transaction", "merchant", "amount"];
const emptyContext: DemoChatContext = { requestIds: [], fields: [] };
const unclear: Text = {
  ru: "Могу ответить по учебным платежам ShadowBank. Назовите клиента или номер транзакции, либо спросите, как оформить спор.",
  en: "I can answer questions about ShadowBank demo payments. Name a customer, enter a transaction ID, or ask how to open a dispute.",
};
const whichPayment: Text = {
  ru: "Уточните имя клиента или номер платежа — тогда я смогу ответить.",
  en: "Which customer or payment ID do you mean?",
};
const dateFormats = {
  ru: new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" }),
  en: new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }),
};

function label(request: BankRequest, language: Language) {
  return language === "ru" ? aliases[request.id]?.name ?? request.name : request.name;
}

function paymentFor(request: BankRequest) {
  const payment = transactions.find((item) => item.id === request.transactionId);
  return validateTransaction(request, payment).valid ? payment : undefined;
}

function missingPayment(request: BankRequest, language: Language) {
  const amount = money(request.amountCents, request.currency);
  const id = request.transactionId;
  return language === "ru"
    ? `${id} не найден в реестре с такими реквизитами. Сумма ${amount} указана только в обращении, списание не подтверждено. Оформить спор нельзя. Сверьте номер в разделе «Транзакции».`
    : `${id} was not found with matching details in the register. ${amount} is the amount reported in the request, not a verified charge. A dispute cannot be opened. Check the ID in Transactions.`;
}

function bankFacts(request: BankRequest, fields: DemoChatField[], language: Language) {
  const payment = paymentFor(request);
  if (!payment) return missingPayment(request, language);
  const values: Record<DemoChatField, string> = {
    transaction: payment.id,
    customer: (language === "ru" ? "клиент " : "customer ") + payment.customerId,
    merchant: payment.merchant,
    amount: money(payment.amountCents, payment.currency),
    currency: payment.currency,
    date: (language === "ru" ? "дата платежа — " : "payment date — ") + dateFormats[language].format(new Date(payment.date)),
    status: (language === "ru" ? "статус платежа — " : "payment status — ") + (language === "ru" && payment.status === "Settled" ? "проведён" : payment.status),
  };
  return fields.map((field) => values[field]).join(" · ").replace(/\.$/, "") + ".";
}

// Localized summaries of the synthetic requests, not determinations of fraud or liability.
function reason(request: BankRequest, language: Language) {
  const payment = paymentFor(request);
  if (!payment) return language === "ru"
    ? "Клиент просит проверить, существует ли платёж с указанным номером."
    : "The customer asks whether the reported payment exists.";
  const amount = money(payment.amountCents, payment.currency);
  if (language === "en") return `The request says: “${request.message}”`;
  return request.id === "REQ-1002"
    ? `По словам клиента, заказ в ${payment.merchant} отменили, но списание на ${amount} осталось в выписке.`
    : `Клиент не узнаёт покупку на ${amount} в ${payment.merchant} и просит проверить списание.`;
}

const screenState: Record<DemoChatView["phase"], Text> = {
  review: { ru: "обращение на проверке, спор ещё не оформлен.", en: "the request is in review; no dispute has been created yet." },
  running: { ru: "сценарий выполняется. Дождитесь результата проверки.", en: "the workflow is running. Wait for the result." },
  matched: { ru: "платёж найден, данные совпали. Спор ещё не оформлен.", en: "the payment matches. No dispute has been created yet." },
  pending: { ru: "спор ждёт подтверждения оператора и ещё не оформлен.", en: "the dispute is waiting for operator confirmation; it has not been created yet." },
  created: { ru: "учебный спор уже оформлен. Повторно создавать его не нужно.", en: "the simulated dispute has already been created. No further action is needed." },
  blocked: { ru: "сверка не пройдена. Платёж не найден или его данные не совпали с обращением.", en: "verification is blocked. The payment was not found or its details did not match the request." },
};

function workflow(request: BankRequest, phase: DemoChatView["phase"] | undefined, language: Language, next: boolean) {
  const ru = language === "ru";
  if (!phase) {
    return next
      ? (ru ? "Если спор ещё не оформлен: " : "If there is no existing dispute: ") + topics.dispute[language]
      : (ru ? "Текущий статус спора неизвестен. Откройте это обращение в демо." : "The current dispute status is unknown. Open this request in the demo.");
  }
  const state = (ru ? "По данным экрана демо: " : "On the demo screen: ") + screenState[phase][language];
  if (phase === "blocked") return state + (ru
    ? ` Сверьте введённый номер с ${request.transactionId}, затем повторите поиск.`
    : ` Check the entered ID against ${request.transactionId}, then try Find payment again.`);
  if (!next) return state;
  if (phase === "review") return state + (ru
    ? ` Нажмите «Найти платёж» для ${request.transactionId}. Если всё совпадает, выберите «Оформить спор», затем «Подтвердить спор».`
    : ` Choose Find payment for ${request.transactionId}. Only if the details match, choose Create dispute, then Confirm dispute.`);
  if (phase === "matched") return state + (ru
    ? " Проверьте реквизиты. Если всё верно, нажмите «Оформить спор»."
    : " Review the details. If correct, choose Create dispute.");
  if (phase === "pending") return state + (ru
    ? " Если всё верно, выберите «Подтвердить спор», иначе «Отмена»."
    : " If everything is correct, choose Confirm dispute. Otherwise, choose Cancel.");
  return state;
}

function findRequests(text: string) {
  const rawIds = text.matchAll(/(?<!\p{L})(req|txn|cus|dsp|sim)[ -]*([0-9]+)(?![0-9\p{L}])/gu);
  const ids = [...new Set(Array.from(rawIds, ([, prefix, code]) => prefix.toUpperCase() + "-" + code))];
  const byId = (r: BankRequest, id: string) => [r.id, r.transactionId, r.customerId].includes(id);
  const unknown = ids.filter((id) => !requests.some((r) => byId(r, id)));
  const matches = requests.filter((r) => ids.some((id) => byId(r, id)) || aliases[r.id]?.pattern.test(text));
  return { matches, unknown };
}

function amounts(selected: BankRequest[], sum: boolean, compare: boolean, language: Language) {
  const ru = language === "ru";
  const registered = selected.flatMap((request) => {
    const payment = paymentFor(request);
    return payment ? [{ request, ...payment }] : [];
  }).sort((a, b) => b.amountCents - a.amountCents);
  const [higher, lower] = registered;
  if (!higher || registered.some((item) => item.currency !== higher.currency)) {
    return ru ? "Недостаточно подтверждённых платежей в одной валюте." : "Not enough verified payments in a single currency.";
  }
  const results: string[] = [];
  if (sum) {
    const total = money(registered.reduce((cents, item) => cents + item.amountCents, 0), higher.currency);
    results.push(ru ? `Итого по реестру: ${total}.` : `Total in the register: ${total}.`);
  }
  if (compare) {
    if (!lower) results.push(ru ? "Для сравнения нужны два платежа в реестре." : "Comparison requires two registered payments.");
    else {
      const difference = money(higher.amountCents - lower.amountCents, higher.currency);
      const high = label(higher.request, language);
      const low = label(lower.request, language);
      results.push(ru ? `${high}: платёж больше на ${difference}.` : `${high} paid ${difference} more than ${low}.`);
    }
  }
  return results.join(" ");
}

export function createDemoAssistant(embed: Embed) {
  let index: Promise<number[][]> | undefined;

  async function inferTopic(message: string): Promise<Topic | undefined> {
    index ??= embed(examples.map((example) => example.text)).catch((error: unknown) => {
      index = undefined;
      throw error;
    });
    const vectors = await index;
    const [query] = await embed([message]);
    if (!query || vectors.length !== examples.length) throw new Error("Invalid demo embeddings");

    const scores = new Map<Topic, number>();
    for (const [offset, { topic }] of examples.entries()) {
      const vector = vectors[offset];
      if (!vector || vector.length !== query.length) throw new Error("Invalid demo vector");
      const similarity = vector.reduce((score, coordinate, dimension) => score + coordinate * query[dimension]!, 0);
      scores.set(topic, Math.max(scores.get(topic) ?? -1, similarity));
    }
    const [best, next] = [...scores.entries()].sort((left, right) => right[1] - left[1]);
    if (!best || best[1] < 0.46 || (next && best[1] - next[1] < 0.025)) return undefined;
    return best[0];
  }

  return async function answer(message: string, prior?: DemoChatContext, hints: DemoChatHints = {}): Promise<DemoChatAnswer> {
    const text = message.normalize("NFKC").toLowerCase().replaceAll("ё", "е").replace(/[‑–—]/g, "-").trim();
    const words = text.replace(/\b(?:req|txn|cus|sim|dsp)[ -]*[0-9]+\b/gu, "");
    const language = /\p{Script=Cyrillic}/u.test(words) ? "ru" : /[a-z]/u.test(words) ? "en" : hints.locale ?? "en";
    const ru = language === "ru";
    const plain = (reply: string): DemoChatAnswer => ({ reply, context: emptyContext });
    if (topicPatterns.boundary?.test(text)) return plain(topics.boundary[language]);

    const { matches, unknown } = findRequests(text);
    if (unknown.length) return plain(unknown.slice(0, 3).map((id) => ru
      ? `${id} не найден среди учебных обращений и платежей ShadowBank.`
      : `${id} was not found in the ShadowBank demo requests or payments.`).join("\n"));

    const compare = /сравн|разниц|вычти|вычесть|насколько (?:больше|меньше)|(?:кто|у кого|у какого|платеж|сумма).*(?:больш|меньш|дороже|дешевле)|\b(?:compare|difference|subtract|more|less|larger|smaller|higher|lower)\b/u.test(text);
    const sum = /итого|в сумме|сложи|суммарн|общая сумма|сумма (?:всех|обоих|двух)|сколько всего|вместе|\b(?:combined|total|sum|add up|together)\b/u.test(text);
    const activeCase = /(?:открыт(?:ы|о|а|у)|выбран|текущ|этот |этому |этого |этом ).*(?:спор|дел[аоеуы]|обращени|заявк|платеж)|(?:на экране|сейчас открыт)|\b(?:this|the open|selected|current|on.screen|visible) (?:case|request|dispute|payment)|on (?:my |the )?screen/u.test(text);
    const followUp = /^(?:а |и |у |что насчет |what about |how about |and |for )/u.test(text);
    const unknownSubject = /(?:(?<!\p{L})(?:у|for)|^(?:what|how) about)\s+(?!(?:меня|кого|какого|каких|какой|него|нее|них|нас|вас|этого|этой|клиента|спора|платежа|обращения|транзакции|заявки|этот|this|that|the|me|them|him|her|a|an|which)(?!\p{L}))\p{L}{2,}|\b[a-z]+['’]s (?:payment|transaction|dispute|case)/u.test(text) ||
      /(?:плат[её]ж|транзакци[яю]|спор[а]?|[Сс]колько заплатил[аи]?)\s+\p{Lu}\p{Ll}+/u.test(message);
    if (!matches.length && !activeCase && unknownSubject) return plain(whichPayment[language]);

    const fields = allFields.filter((field) => fieldPatterns[field].test(text));
    const dispute = /спор|оспарив|обращени|заявк|\b(?:dispute|case|request)\b/u.test(text);
    const switchStatus = followUp && (hints.focus === "paymentStatus" || hints.focus === "disputeStatus") &&
      !fields.length && /(?:платеж[ае]?|спор[ае]?|обращени[ея]|транзакци[яи]|\b(?:dispute|case|payment|transaction)\b)[?.!]*$/u.test(text);
    if (switchStatus) fields.push("status");
    const status = fields.includes("status");
    const actions = /^(?:пожалуйста,? )?(?:оформи|подтверди|открой|создай|запусти)(?!\p{L})|^(?:(?:can|could|will) you |please )?(?:open|file|create|confirm|start|run)\b/u.test(text);
    const count = /сколько (?:раз|списаний|операций|платежей|транзакций)|how many (?:times|charges|payments|transactions)/u.test(text);
    const blocked = /блокир|не получа|не могу|не уда|не совпад|не найден|нельзя|не находит|ошибк|не дает|\b(?:blocked|missing|failed|mismatch|not found|can['’]?t|cannot)\b/u.test(text);
    const payment = /платеж|транзакц|покупк|списани|списал|оплат|\b(?:payment|transaction|charge|purchase|pay|paid)\b/u.test(text);
    const why = /(?:почему|зачем|\bwhy\b)[?! .]*$/u.test(text) ||
      ((dispute || payment || matches.length) && /почему|зачем|\bwhy\b/u.test(text)) ||
      /причин|клиент обратил|что (?:произошло|случилось)|в чем (?:дело|проблема)|на что жалуется|\b(?:reason|what happened|complaint|what went wrong)\b/u.test(text);
    const askStatus = dispute && (status || /оформлен|создан|на каком этапе|уже есть|что с (?:текущим|открытым)|\b(?:created|pending|opened|already open|stage|progress)\b/u.test(text));
    const payStatus = status && (!askStatus || /(?:статус платежа и|и платежа|payment (?:status and|and)|and (?:the )?payment)/u.test(text));
    const askNext = actions || /дальше|следующ\p{L}* шаг|что (?:мне )?делать|(?:как|могу ли я|могу я|можно ли) (?:мне )?подтвердить|\bnext\b|what (?:should|can|do) i do|(?:how (?:to|do i)|can i) confirm/u.test(text);
    let topic = (Object.keys(topicPatterns) as Topic[]).find((key) => topicPatterns[key]?.test(text));
    const known = fields.length || compare || sum || count || blocked || why || askStatus || askNext || activeCase || payment;

    // Never send recognized lookups through semantic matching. A weak match must
    // not turn an unrelated question into instructions about the visible case.
    if (!matches.length && !known && !topic && !(followUp && prior?.requestIds.length)) {
      topic = await inferTopic(message);
      if (!topic) return plain(unclear[language]);
    }
    if (topic === "boundary" || topic === "help" || topic === "lookup" || topic === "duplicate") {
      return plain(topics[topic][language]);
    }

    const remembered = requests.filter((r) => prior?.requestIds.includes(r.id));
    const visible = requests.filter((r) => hints.view?.requestId === r.id);
    // A named case wins over the visible case. A change of topic must not leak
    // the active screen's phase onto a different request.
    const selected = matches.length ? matches : activeCase ? visible :
      (compare || sum || count) && remembered.length < 2 && !/(?<!\p{L})(?:он|она|его|ее|него|нее|клиент|у клиента)(?!\p{L})|\b(?:he|she|him|her|his)\b/u.test(text)
        ? requests.filter(paymentFor)
        : remembered.length ? remembered : visible;

    const carry = !known && !topic && followUp && remembered.length ? hints.focus : undefined;
    const verify = topic === "verify" || carry === "verify";
    const block = blocked || topic === "missing" || carry === "block";
    const reasonAsked = carry === "reason" || (why && !block && !askStatus);
    const disputeStatus = askStatus || carry === "disputeStatus";
    const next = askNext || carry === "next" || (!block && !reasonAsked && topicPatterns.dispute?.test(text)) || topic === "dispute";
    const counts = count || carry === "count";
    const instructions = next || disputeStatus || block;
    if (!selected.length) {
      if (activeCase) return plain(whichPayment[language]);
      if (block) return plain(topics.missing[language]);
      if (instructions && !next) return plain(whichPayment[language]);
      const tips = [verify && topics.verify[language], next && topics.dispute[language]].filter(Boolean);
      return plain(tips.join("\n\n") || whichPayment[language]);
    }
    if (instructions && matches.length > 1 && !compare && !sum) return plain(ru
      ? "Указаны разные обращения. Выберите одно обращение и проверьте его номер платежа."
      : "Those references point to different requests. Select one request and check its payment ID.");

    const explicit = fields.filter((field) =>
      (field !== "status" || payStatus) && !(counts && field === "amount") && !(compare && field === "customer"),
    );
    const facts = compare || sum ? [...new Set<DemoChatField>(["amount", ...explicit])]
      : explicit.length ? explicit
        : counts || reasonAsked || ((instructions || verify) && !/что оплатил|что за платеж|покажи платеж|what did .* pay|show .*payment/u.test(text)) ? []
          : !known && !topic && followUp && prior?.fields.length ? [...new Set(prior.fields)]
            : defaultFields;
    const focus: DemoChatFocus = block ? "block" : reasonAsked ? "reason" : disputeStatus ? "disputeStatus"
      : next ? "next" : verify ? "verify" : counts ? "count" : facts.includes("status") ? "paymentStatus"
        : facts.length === 1 && facts[0] === "amount" ? "amount" : facts.length === 1 && facts[0] === "merchant" ? "merchant" : "payment";

    const parts: string[] = [];
    if (actions) parts.push(ru
      ? "Я могу только объяснить шаги. Чат не меняет данные демо."
      : "I can only explain the steps. Chat cannot change the demo.");
    if (verify) parts.push(topics.verify[language]);
    for (const request of selected) {
      const phase = hints.view?.requestId === request.id ? hints.view.phase : undefined;
      const lines: string[] = [];
      if (reasonAsked) lines.push(reason(request, language));
      if (!paymentFor(request)) {
        lines.push(missingPayment(request, language));
      } else {
        if (facts.length) lines.push(bankFacts(request, facts, language));
        if (counts) lines.push(ru
          ? "В учебном реестре по обращению один платёж. Других списаний в нём нет."
          : "The demo register shows one payment for this request and no other charges.");
        if (instructions || (verify && phase === "blocked")) lines.push(workflow(request, phase, language, !!next));
        if (verify && !lines.length) lines.push(bankFacts(request, ["transaction", "customer", "amount", "currency"], language));
      }
      if (lines.length) parts.push(`${label(request, language)} · ${request.id}: ${lines.join(" ")}`);
    }
    if (compare || sum) parts.push(amounts(selected, sum, compare, language));
    return { reply: parts.join("\n\n"), context: { requestIds: selected.map((r) => r.id), fields: facts }, focus };
  };
}

async function loadModel() {
  const { pipeline } = await import("@huggingface/transformers");
  return pipeline("feature-extraction", modelId, {
    revision: modelRevision,
    dtype: "q8",
    device: "cpu",
    cache_dir: process.env.VERCEL === "1" ? "/tmp/shadowbank-model" : undefined,
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
}

let model: ReturnType<typeof loadModel> | undefined;
export const answerDemoQuestion = createDemoAssistant(async (texts) => {
  model ??= loadModel().catch((error: unknown) => {
    model = undefined;
    throw error;
  });
  const extractor = await model;
  const result = await extractor(texts, { pooling: "mean", normalize: true });
  return result.tolist() as number[][];
});

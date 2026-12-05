import {
  money,
  requests,
  transactions,
  type Request as BankRequest,
} from "../src/demo/syntheticBank.js";
import type {
  DemoChatAnswer,
  DemoChatContext,
  DemoChatField,
} from "../src/demo/demo-chat-protocol.js";

const modelId = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const modelRevision = "2c4055b12046f11709e9df2c122e59ffbdc2f900";

type Language = "ru" | "en";
type Text = Record<Language, string>;
type Embed = (texts: string[]) => Promise<number[][]>;

const topics = {
  dispute: {
    examples: ["Как оформить спор по платежу?", "Что делать с обращением клиента?", "How do I open a payment dispute?"],
    ru: "Выберите обращение и нажмите «Найти платёж». Сверьте реквизиты, нажмите «Оформить спор», затем «Подтвердить спор».",
    en: "Select the request and choose Find payment. Check the details, open the dispute, then confirm it.",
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
    ru: "Я помогаю с учебными платежами ShadowBank. Здесь используются вымышленные счета и операции.",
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
  merchant: /получател|магазин|продавец|кому (?:ушел|поступил|платеж)|где (?:оплатил|списал)|merchant|paid to|store name/u,
  amount: /сумм|сколько|стоимост|how much|\bamount\b/u,
  currency: /валют|currency/u,
  date: /когда|дата|какого числа|\bwhen\b|\bdate\b/u,
  status: /статус|проведен|заверш[её]н|\bstatus\b|\bsettled\b/u,
};

const topicPatterns: Partial<Record<Topic, RegExp>> = {
  boundary: /(?:мо[ейя]|реальн\p{L}*|настоящ\p{L}*) (?:счет|карт|перевод)|real (?:bank|account|card|transfer)|my (?:bank account|credit card)/u,
  verify: /(?:что|какие (?:поля|данные|реквизиты)) (?:нужно )?(?:сверить|проверить)|(?:свер|провер|совп|реквизит).*(?:перед|до) подтверждени|what (?:should|do) i (?:check|match)/u,
  duplicate: /(?:повторн|еще раз|второй спор|another dispute|duplicate dispute|same payment twice)/u,
  dispute: /оспорит|оспори|оформить спор|открыть спор|создать спор|(?:open|file|start|raise) (?:a |the )?dispute|dispute (?:this|the) charge/u,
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

function bankFacts(request: BankRequest, fields: DemoChatField[], language: Language) {
  const payment = transactions.find((item) => item.id === request.transactionId);
  const customer = label(request, language);
  if (!payment) {
    const declared = fields.includes("amount") ? money(request.amountCents, request.currency) : null;
    if (language === "ru") {
      return customer + " — " + request.transactionId + " не найден в реестре." +
        (declared ? " В обращении указано " + declared + "." : "") + " По этому номеру оформить спор нельзя.";
    }
    return customer + " — " + request.transactionId + " was not found in the register." +
      (declared ? " The request reports " + declared + "." : "") + " A dispute cannot be opened for this ID.";
  }
  const values: Record<DemoChatField, string> = {
    transaction: payment.id,
    customer: (language === "ru" ? "клиент " : "customer ") + payment.customerId,
    merchant: payment.merchant,
    amount: money(payment.amountCents, payment.currency),
    currency: payment.currency,
    date: (language === "ru" ? "дата платежа — " : "payment date — ") + dateFormats[language].format(new Date(payment.date)),
    status: (language === "ru" ? "статус — " : "status — ") + (language === "ru" && payment.status === "Settled" ? "проведён" : payment.status),
  };
  return customer + " — " + fields.map((field) => values[field]).join(" · ") + ".";
}

function findRequests(text: string, compare: boolean) {
  const rawIds = text.matchAll(/(?<!\p{L})(req|txn|cus)[ -]*([0-9]+)(?![0-9\p{L}])/gu);
  const ids = [...new Set(Array.from(rawIds, ([, prefix, code]) => prefix.toUpperCase() + "-" + code))];
  const matches = requests.filter((request) =>
    ids.some((id) => [request.id, request.transactionId, request.customerId].includes(id)) ||
    ((!ids.length || compare) && aliases[request.id]?.pattern.test(text)),
  );
  const unknownIds = ids.filter((id) => !requests.some((r) => [r.id, r.transactionId, r.customerId].includes(id)));
  return { matches, unknownIds };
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

  return async function answer(message: string, prior?: DemoChatContext): Promise<DemoChatAnswer> {
    const language: Language = /\p{Script=Cyrillic}/u.test(message) ? "ru" : "en";
    const text = message.normalize("NFKC").toLowerCase().replaceAll("ё", "е").replace(/[‑–—]/g, "-");
    const compare = /сравн|(?:у (?:кого|какого)|какой плат[её]ж).*(?:больш|меньш|дороже)|\bcompare\b|which (?:payment|one).*(?:larger|higher|more|less)/u.test(text);
    const { matches, unknownIds } = findRequests(text, compare);
    const explicitFields = allFields.filter((field) => fieldPatterns[field].test(text));
    const topic = (Object.keys(topicPatterns) as Topic[]).find((key) => topicPatterns[key]?.test(text));

    if (topic === "boundary") return { reply: topics.boundary[language], context: emptyContext };
    const switchCustomer = /(?:(?<!\p{L})(?:у|for)|^what about)\s+(?!(?:меня|кого|какого|каких|какой|него|нее|них|нас|вас|этого|этой|клиента|этот|this|that|the|me|them|him|her|a|an|which)(?!\p{L}))\p{L}{2,}/u.test(text);
    const referBack = explicitFields.length > 0 || compare ||
      /^(?:а |и |а про |what about |and )|этот платеж|эта транзакция|that payment/u.test(text);
    const remembered = requests.filter((r) => prior?.requestIds.includes(r.id));
    let selected = matches;
    if (!selected.length && !unknownIds.length) {
      if (compare && remembered.length < 2 && !switchCustomer) {
        selected = requests.filter((r) => transactions.some((t) => t.id === r.transactionId));
      } else if (referBack && !switchCustomer) {
        selected = remembered;
      }
    }
    const fields = compare
      ? Array.from(new Set<DemoChatField>(["amount", ...explicitFields]))
      : explicitFields.length ? explicitFields
        : referBack && prior?.fields.length ? [...new Set(prior.fields)]
          : defaultFields;

    const parts = unknownIds.map((id) => language === "ru"
      ? id + " не найден среди учебных записей ShadowBank."
      : id + " was not found in the ShadowBank demo records.");
    if (selected.length) {
      parts.push(...selected.map((request) => bankFacts(request, fields, language)));
    }
    if (compare && selected.length > 1) {
      const compared = selected.flatMap((request) => {
        const payment = transactions.find((transaction) => transaction.id === request.transactionId);
        return payment ? [{ request, ...payment }] : [];
      }).sort((a, b) => b.amountCents - a.amountCents);
      const [higher, lower] = compared;
      if (higher && lower && higher.currency === lower.currency && higher.amountCents !== lower.amountCents) {
        const difference = money(higher.amountCents - lower.amountCents, higher.currency);
        parts.push(language === "ru"
          ? "Платёж клиента " + label(higher.request, language) + " больше на " + difference + "."
          : label(higher.request, language) + "'s payment is " + difference + " higher.");
      }
    }

    if (topic && (topic !== "dispute" || !selected.length ||
      selected.some((r) => transactions.some((t) => t.id === r.transactionId)))) {
      parts.push(topics[topic][language]);
    }
    if (parts.length) {
      return {
        reply: parts.join("\n\n"),
        context: selected.length ? { requestIds: selected.map((r) => r.id), fields } : emptyContext,
      };
    }
    if (switchCustomer || (explicitFields.length && text.trim().split(/\s+/u).length < 5)) {
      return { reply: whichPayment[language], context: emptyContext };
    }
    const inferred = await inferTopic(message);
    if (!inferred && explicitFields.length) {
      return { reply: whichPayment[language], context: emptyContext };
    }
    return { reply: inferred ? topics[inferred][language] : unclear[language], context: emptyContext };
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

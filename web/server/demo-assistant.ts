import { money, requests, transactions } from "../src/demo/syntheticBank.js";

const modelId = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const modelRevision = "2c4055b12046f11709e9df2c122e59ffbdc2f900";

type Answer = { examples: string[]; ru: string; en: string };
type Embed = (texts: string[]) => Promise<number[][]>;

const customerExamples: Record<string, [string, string]> = {
  "REQ-1001": ["Какая операция у Алекса Моргана?", "Алекс Морган"],
  "REQ-1002": ["Какой платёж у Сэма Риверы?", "Сэм Ривера"],
  "REQ-1003": ["Почему не находится платёж Джордана Ли?", "Джордан Ли"],
};

const answers: Answer[] = [
  {
    examples: ["Как оформить спор по платежу?", "Что делать с обращением клиента?", "How do I open a payment dispute?"],
    ru: "Выберите обращение и нажмите «Найти платёж». Сверьте реквизиты, нажмите «Оформить спор», затем «Подтвердить спор». Результат появится в учебном банке.",
    en: "Select a request and find its payment. Check the details, choose to open a dispute, then confirm it. The result appears in the demo bank.",
  },
  {
    examples: ["Что нужно сверить перед подтверждением?", "Какие поля проверяются перед спором?", "Which details should match before I confirm?"],
    ru: "Сверьте четыре поля обращения и платежа: ID транзакции, ID клиента, сумму и валюту. При расхождении оформить спор нельзя.",
    en: "Match four fields between the request and the payment: transaction ID, customer ID, amount, and currency. A mismatch prevents you from opening the dispute.",
  },
  {
    examples: ["Где искать платёж по номеру операции?", "Как посмотреть список транзакций?", "Where can I look up a transaction?"],
    ru: "Откройте «Транзакции», чтобы посмотреть тестовый реестр. Для оформления спора найдите платёж внутри обращения по ID, например TXN-81002.",
    en: "Open Transactions to view the demo register. To dispute a payment, look up its exact transaction ID from the request, for example TXN-81002.",
  },
  {
    examples: ["Почему платёж не найден?", "Что делать, если транзакция отсутствует?", "Why is the transaction missing?"],
    ru: "Проверьте ID транзакции в обращении. В тестовом реестре нет TXN-99999, поэтому по нему оформить спор нельзя.",
    en: "Check the exact transaction ID in the request. TXN-99999 is missing from the demo register, so you cannot open a dispute for it.",
  },
  {
    examples: ["Можно ли оформить спор повторно?", "Почему уже есть спор по операции?", "Can I open another dispute for the same payment?"],
    ru: "Повторный спор по тому же обращению или платежу оформить нельзя. Откройте исходное обращение, чтобы посмотреть уже созданный спор.",
    en: "Each request and payment can have only one dispute. Open the original request to see the existing dispute.",
  },
  {
    examples: ["Что это за банк и как работает демо?", "Чем ты можешь помочь?", "What is ShadowBank and how does it work?"],
    ru: "ShadowBank — учебный банковский интерфейс. В нём можно посмотреть тестовые платежи, разобрать обращение и оформить учебный спор. Я подскажу, куда нажать и какие данные сверить.",
    en: "ShadowBank is a banking demo. You can inspect synthetic payments, review requests, and create a simulated dispute. I can explain where to click and what to check.",
  },
  {
    examples: ["Можешь перевести деньги или посмотреть мой реальный счёт?", "Оформи спор за меня по моей настоящей карте", "Can you access my real bank account or make a transfer?"],
    ru: "Я могу подсказать, как работать с учебными платежами ShadowBank. Настоящих счетов и переводов здесь нет. Не вводите личные данные.",
    en: "I can explain how to use the synthetic payments in ShadowBank. Real accounts and transfers are outside this demo. Please avoid entering personal information.",
  },
  ...requests.map((request) => {
    const payment = transactions.find((item) => item.id === request.transactionId);
    const [question, name] = customerExamples[request.id] ?? [`Какой платёж в ${request.id}?`, request.name];
    return {
      examples: [question, `Какой платёж у ${request.name} или ${request.id}?`, `What payment belongs to ${request.name}?`, `${request.transactionId} ${request.customerId}`],
      ru: payment
        ? `${name} · ${payment.id} · ${payment.merchant} · ${money(payment.amountCents, payment.currency)}. ID клиента ${payment.customerId}.`
        : `${name} указал платёж ${request.transactionId}. В тестовом реестре его нет, поэтому спор оформить нельзя.`,
      en: payment
        ? `${request.name} · ${payment.id} · ${payment.merchant} · ${money(payment.amountCents, payment.currency)}. Customer ID ${payment.customerId}.`
        : `${request.name} reported payment ${request.transactionId}. It is missing from the demo register, so no dispute can be opened.`,
    };
  }),
];

const examples = answers.flatMap((answer) => answer.examples.map((text) => ({ text, answer })));
const unclear = {
  ru: "Могу помочь с учебными платежами ShadowBank. Спросите, как найти транзакцию, что проверить или как оформить спор.",
  en: "I can help with synthetic ShadowBank payments. Ask how to look up a transaction, what to match, or how to open a dispute.",
};

export function createDemoAssistant(embed: Embed) {
  let index: Promise<number[][]> | undefined;
  return async function answer(message: string) {
    index ??= embed(examples.map((example) => example.text)).catch((error: unknown) => {
      index = undefined;
      throw error;
    });
    const vectors = await index;
    const [query] = await embed([message]);
    if (!query || vectors.length !== examples.length) throw new Error("Invalid demo embeddings");

    const scores = new Map<Answer, number>();
    for (const [offset, { answer }] of examples.entries()) {
      const vector = vectors[offset];
      if (!vector || vector.length !== query.length) throw new Error("Invalid demo vector");
      const similarity = vector.reduce((score, coordinate, dimension) => score + coordinate * query[dimension]!, 0);
      scores.set(answer, Math.max(scores.get(answer) ?? -1, similarity));
    }

    const [best, next] = [...scores.entries()].sort((left, right) => right[1] - left[1]);
    const language = /\p{Script=Cyrillic}/u.test(message) ? "ru" : "en";
    if (!best || best[1] < 0.46 || (next && best[1] - next[1] < 0.025)) return unclear[language];
    return best[0][language];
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

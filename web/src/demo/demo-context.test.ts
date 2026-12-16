import assert from "node:assert/strict";
import { test } from "node:test";
import { handleDemoChat } from "../../api/demo-chat.js";
import { createDemoAssistant } from "../../server/demo-assistant.js";
import { demoChatAnswerSchema, type DemoChatAnswer, type DemoChatView } from "./demo-chat-protocol.js";

const offline = createDemoAssistant(async () => assert.fail("A known intent should not need the embedding model"));
const sam: DemoChatView = { requestId: "REQ-1002", phase: "review" };
const alex: DemoChatView = { requestId: "REQ-1001", phase: "review" };

function post(body: object) {
  return handleDemoChat(new Request("https://example.test/api/demo-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), offline);
}

async function ask(message: string, view?: DemoChatView, prior?: DemoChatAnswer) {
  const response = await post({ message, view, context: prior?.context, focus: prior?.focus });
  assert.equal(response.status, 200, message);
  const answer = demoChatAnswerSchema.parse(await response.json());
  assert.ok(answer.context);
  return { ...answer, context: answer.context };
}

test("old clients still work; language-neutral IDs honor the optional locale", async () => {
  const first = await ask("Show Sam's payment");
  const follow = await post({ message: "How much?", context: first.context });
  assert.match((await follow.json()).reply, /48\.50/);
  const id = await post({ message: "TXN-81002", locale: "ru" });
  assert.match((await id.json()).reply, /Сэм Ривера/);
  assert.match((await (await post({ message: "Why is Sam disputing this?", locale: "ru" })).json()).reply, /cancelled/i);
});

test("screen hints and focus reject raw data, unknown enums and impossible Jordan states", async () => {
  for (const options of [
    { locale: "fr" }, { focus: "doAction" }, { view: { ...sam, input: "anything" } },
    { view: { ...sam, phase: "approved" } }, { view: { ...sam, requestId: "REQ-0000" } },
    ...["matched", "pending", "created"].map((phase) => ({ view: { requestId: "REQ-1003", phase } })),
  ]) {
    const response = await post({ message: "Sam", ...options });
    assert.equal(response.status, 400);
  }
});

test("reason carries across named follow-ups; an explicit on-screen question overrides memory", async () => {
  const reason = await ask("Почему Сэм оспаривает платёж?", sam);
  assert.match(reason.reply, /отменили.*списание.*48\.50/);
  const other = await ask("А у Алекса?", sam, reason);
  assert.match(other.reply, /не узнаёт.*129\.99/);
  assert.doesNotMatch(other.reply, /Сэм|отменили/);
  const screen = await ask("Какой статус у открытого сейчас спора?", sam, other);
  assert.match(screen.reply, /Сэм.*на проверке/);
  assert.doesNotMatch(screen.reply, /проведён|Settled|Алекс/);
  const english = await ask("Why is Sam disputing this payment?", alex);
  assert.match(english.reply, /cancelled.*still appears/);
  assert.match((await ask("What about Alex?", alex, english)).reply, /not recognize/);
});

test("the dispute is not a payment and a different request has no known screen state", async () => {
  const created = { ...sam, phase: "created" } as const;
  const payment = await ask("What is the payment status for REQ-1002?", created);
  assert.match(payment.reply, /Settled/);
  assert.doesNotMatch(payment.reply, /created/);
  const current = await ask("What is the dispute status for REQ-1002?", created);
  assert.match(current.reply, /screen.*already been created/);
  assert.doesNotMatch(current.reply, /Settled|DSP-/);
  const other = await ask("And Alex?", created, current);
  assert.match(other.reply, /Alex.*status is unknown/);
  assert.doesNotMatch(other.reply, /created|Settled/);
  assert.match((await ask("Какой статус спора у Сэма?")).reply, /статус спора неизвестен/i);
});

test("Jordan's unverified amount cannot become a payment or a confirmation path", async () => {
  const jordan = await ask("Покажи платёж Джордана", sam);
  assert.match(jordan.reply, /TXN-99999.*не найден.*75\.00.*только в обращении/);
  for (const question of ["Как оформить спор?", "А как оформить спор?", "Как открыть спор?", "How do I open a dispute?"]) {
    const result = await ask(question, sam, jordan);
    assert.deepEqual(result.context.requestIds, ["REQ-1003"]);
    assert.match(result.reply, /TXN-99999.*(?:нельзя|cannot be opened)/);
    assert.doesNotMatch(result.reply, /Сэм|Сам|Sam|Подтвердить спор|Confirm dispute/i);
  }
  const absent = await ask("Is the payment for REQ-1003 in the register?", sam);
  assert.match(absent.reply, /not found.*reported/);
});

test("blocked, in-flight and completed cases never suggest approval; pending does", async () => {
  for (const [phase, expected] of [
    ["blocked", /не пройдена.*TXN-81001/], ["created", /уже оформлен/], ["running", /дождитесь/i],
  ] as const) {
    const answer = await ask("Какой следующий шаг?", { ...alex, phase });
    assert.match(answer.reply, expected);
    assert.doesNotMatch(answer.reply, /«Оформить спор»|«Подтвердить спор»/);
  }
  assert.match((await ask("Why is REQ-1002 blocked?", { ...sam, phase: "blocked" })).reply, /blocked.*TXN-81002/);
  assert.match((await ask("Что дальше?", { ...sam, phase: "matched" })).reply, /«Оформить спор»/);
  assert.match((await ask("What is the next step for REQ-1002?", { ...sam, phase: "pending" })).reply, /Confirm dispute.*Cancel/);
});

test("verify + how-to are both answered and the assistant cannot create a dispute", async () => {
  const question = await ask("Что нужно сверить и как оформить спор?", sam);
  assert.match(question.reply, /ID транзакции.*ID клиента.*сумму.*валюту.*Найти платёж.*Подтвердить спор/s);
  const english = await ask("What should I check and how do I open a dispute?", alex);
  assert.match(english.reply, /transaction ID.*customer ID.*amount.*currency.*Find payment.*Confirm dispute/s);
  assert.match((await ask("Оформи спор за меня", sam)).reply, /не меняет данные/);
});

test("register arithmetic never counts Jordan's declared amount; a count isn't a price", async () => {
  assert.match((await ask("Who paid more, Alex or Sam?", sam)).reply, /Alex Morgan paid \$81\.49 more than Sam Rivera/);
  assert.match((await ask("Вычти сумму Сэма из суммы Алекса", sam)).reply, /больше на \$81\.49/);
  assert.match((await ask("Сколько всего заплатили Алекс и Сэм?", sam)).reply, /Итого по реестру: \$178\.49/);
  assert.match((await ask("Total for Jordan, Alex and Sam?", sam)).reply, /not found.*Total in the register: \$178\.49/s);
  const count = await ask("Сколько раз списали деньги у Сэма?", sam);
  assert.match(count.reply, /один платёж/);
  assert.doesNotMatch(count.reply, /48\.50/);
});

test("unknown subjects, IDs and conflicting references don't inherit a valid visible payment", async () => {
  const valid = await ask("Платёж Сэма", sam);
  for (const question of ["А сколько у Ивана?", "Покажи платёж Кристины", "Show John's payment", "How do I dispute TXN-12345?", "Как оформить спор по REQ-1001 и TXN-81002?"]) {
    const unknown = await ask(question, sam, valid);
    assert.deepEqual(unknown.context.requestIds, [], question);
    assert.doesNotMatch(unknown.reply, /48\.50|129\.99|Подтвердить спор|Confirm dispute/i);
  }
});

test("short questions can change the status subject, not just the customer", async () => {
  const payment = await ask("А статус?", sam);
  assert.match(payment.reply, /проведён/);
  const dispute = await ask("А спор?", sam, payment);
  assert.match(dispute.reply, /на проверке/);
  assert.doesNotMatch(dispute.reply, /проведён/);
  assert.match((await ask("А платёж?", sam, dispute)).reply, /проведён/);
  assert.match((await ask("Какой статус у спора?", sam)).reply, /на проверке/);
  assert.match((await ask("Какой статус у платежа?", sam)).reply, /проведён/);
  assert.match((await ask("Is a dispute already open?", sam)).reply, /in review/);
});

test("a personal total is distinct from the sum of both payments", async () => {
  const reason = await ask("Почему клиент обратился?", sam);
  assert.match(reason.reply, /заказ.*отменили/);
  const personal = await ask("А сколько всего он заплатил?", sam, reason);
  assert.match(personal.reply, /48\.50/);
  assert.doesNotMatch(personal.reply, /178\.49|129\.99/);
  assert.match((await ask("Какая сумма обоих платежей?", sam, personal)).reply, /178\.49/);
});

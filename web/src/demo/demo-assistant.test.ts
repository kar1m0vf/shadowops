import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoAssistant } from "../../server/demo-assistant.js";

const fuzzyReviewQuestion = "What should line up before I give the green light?";

function reviewVector(text: string): number[] {
  if (text === fuzzyReviewQuestion || /details should match/i.test(text)) return [1, 0, 0];
  if (/weather/i.test(text)) return [0, 0, 1];
  return [0, 1, 0];
}

function bankAssistant() {
  // Equal scores cannot resolve an intent. Exact synthetic facts must stand on their own.
  return createDemoAssistant(async (texts) => texts.map(() => [1, 0]));
}

test("follows a short amount question and switches to another customer", async () => {
  const assistant = bankAssistant();
  const first = await assistant("Покажи платёж Сэма");
  assert.match(first.reply, /TXN-81002/i);
  assert.match(first.reply, /Harbor Books/i);
  assert.deepEqual(first.context.requestIds, ["REQ-1002"]);

  const amount = await assistant("А сколько?", first.context);
  assert.match(amount.reply, /\b48[.,]50\b/);
  assert.doesNotMatch(amount.reply, /\b129[.,]99\b/);
  assert.deepEqual(amount.context, { requestIds: ["REQ-1002"], fields: ["amount"] });

  const switched = await assistant("А у Алекса?", amount.context);
  assert.match(switched.reply, /\b129[.,]99\b/);
  assert.doesNotMatch(switched.reply, /\b48[.,]50\b/);
  assert.deepEqual(switched.context, { requestIds: ["REQ-1001"], fields: ["amount"] });
});

test("reports an unknown explicit transaction instead of substituting the previous one", async () => {
  const assistant = bankAssistant();
  const first = await assistant("Show me Sam Rivera’s payment");
  assert.match(first.reply, /TXN-81002/i);
  assert.deepEqual(first.context.requestIds, ["REQ-1002"]);

  const missing = await assistant("Есть ли TXN-11111?", first.context);
  assert.match(missing.reply, /TXN-11111/i);
  assert.match(missing.reply, /не найден|не числится|нет|не удалось найти/i);
  assert.doesNotMatch(missing.reply, /TXN-(?:81001|81002|99999)|Harbor Books/i);

  const otherCustomer = await assistant("А сколько у Ивана?", first.context);
  assert.match(otherCustomer.reply, /Уточните имя/i);
  assert.doesNotMatch(otherCustomer.reply, /48[.,]50/);
  assert.deepEqual(otherCustomer.context.requestIds, []);
});

test("compares registered amounts and retains both payments for a date follow-up", async () => {
  const assistant = bankAssistant();
  const comparison = await assistant("У какого из двух платежей сумма больше?");
  assert.match(comparison.reply, /129[.,]99/);
  assert.match(comparison.reply, /48[.,]50/);
  assert.match(comparison.reply, /больше на \$81\.49/i);
  const dates = await assistant("А когда?", comparison.context);
  assert.match(dates.reply, /6 октября/);
  assert.match(dates.reply, /7 октября/);
});

test("answers a payment-and-dispute question with the transaction and the workflow", async () => {
  const assistant = bankAssistant();
  const answer = await assistant("Что оплатил Сэм и как оформить спор?");
  assert.match(answer.reply, /TXN-81002/i);
  assert.match(answer.reply, /Harbor Books/i);
  assert.match(answer.reply, /\b48[.,]50\b/);
  assert.match(answer.reply, /оформить спор/i);
  assert.match(answer.reply, /подтвердить спор/i);
  assert.deepEqual(answer.context.requestIds, ["REQ-1002"]);
});

test("uses semantic matching for paraphrased workflow questions and declines unrelated topics", async () => {
  let indexBuilds = 0;
  const assistant = createDemoAssistant(async (texts) => {
    if (texts.length > 1) indexBuilds += 1;
    return texts.map(reviewVector);
  });
  const review = await assistant(fuzzyReviewQuestion);
  assert.match(review.reply, /transaction ID.*customer ID.*amount.*currency/i);
  assert.deepEqual(review.context.requestIds, []);

  const outside = await assistant("What will the weather be tomorrow?");
  assert.match(outside.reply, /ShadowBank|synthetic|demo/i);
  assert.deepEqual(outside.context.requestIds, []);
  assert.equal(indexBuilds, 1);
});

test("can retry after the model fails to build its index", async () => {
  let attempts = 0;
  const assistant = createDemoAssistant(async (texts) => {
    if (texts.length > 1 && ++attempts === 1) throw new Error("model failed to load");
    return texts.map(reviewVector);
  });

  await assert.rejects(assistant(fuzzyReviewQuestion), /model failed/);
  assert.match((await assistant(fuzzyReviewQuestion)).reply, /transaction ID.*customer ID.*amount.*currency/i);
  assert.equal(attempts, 2);
});

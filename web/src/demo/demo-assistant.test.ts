import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoAssistant } from "../../server/demo-assistant.js";

test("answers in the visitor's language using the matched synthetic payment", async () => {
  let indexBuilds = 0;
  const assistant = createDemoAssistant(async (texts) => {
    if (texts.length > 1) indexBuilds += 1;
    return texts.map((text) => (
      /Сэм|Сэма|Sam Rivera|TXN-81002/i.test(text) ? [1, 0, 0] : [0, 1, 0]
    ));
  });
  const russian = await assistant("Какая сумма операции у Сэма?");
  const english = await assistant("Show me Sam Rivera's payment");
  assert.match(russian, /Сэм Ривера.*TXN-81002.*Harbor Books.*\$48\.50/);
  assert.match(english, /Sam Rivera.*TXN-81002.*Harbor Books.*\$48\.50/);
  assert.equal(indexBuilds, 1);
});

test("explains review and declines questions outside the available demo topics", async () => {
  const assistant = createDemoAssistant(async (texts) => texts.map((text) => {
    if (text.includes("погода")) return [0, 0, 1];
    if (/сверить|поля проверяются|details should match/i.test(text)) return [1, 0, 0];
    return [0, 1, 0];
  }));
  assert.match(await assistant("Какие данные мне нужно сверить?"), /ID транзакции, ID клиента, сумму и валюту/);
  assert.match(await assistant("Какая завтра погода?"), /^Могу помочь с учебными платежами/);
});

test("can retry after the model fails to build its index", async () => {
  let attempts = 0;
  const assistant = createDemoAssistant(async (texts) => {
    if (texts.length > 1 && ++attempts === 1) throw new Error("model failed to load");
    return texts.map((text) => (/спор повторно|уже есть спор|another dispute/i.test(text) ? [1, 0] : [0, 1]));
  });
  await assert.rejects(assistant("Можно ли открыть спор повторно?"), /model failed/);
  assert.match(await assistant("Можно ли открыть спор повторно?"), /Повторный спор/);
  assert.equal(attempts, 2);
});

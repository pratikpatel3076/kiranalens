// Needs a local MongoDB. Uses its own database and removes it afterwards. No AI calls are made.
import assert from "node:assert";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import mongoose from "mongoose";

const PORT = 8095;
const MONGO_URI = `mongodb://127.0.0.1:27017/kiranalens_test_${process.pid}`;
const url = `http://127.0.0.1:${PORT}`;
let server;

const generate = (body) =>
  fetch(`${url}/api/stores/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });

before(async () => {
  await mongoose.connect(MONGO_URI);
  const env = { ...process.env, PORT, MONGO_URI, GROQ_API_KEY: "dummy" };
  server = spawn("node", ["index.js"], { cwd: new URL("..", import.meta.url), env, stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${url}/health`).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
});

after(async () => {
  server.kill("SIGKILL");
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("several first scores of a new store at once all succeed", async () => {
  for (let round = 0; round < 5; round++) {
    const { storeId } = await (await generate({})).json();
    const answers = await Promise.all([1, 2, 3, 4].map(() => fetch(`${url}/api/stores/${storeId}/score`)));
    assert.deepStrictEqual(answers.map((r) => r.status), [200, 200, 200, 200]);
    const scores = await Promise.all(answers.map(async (r) => (await r.json()).ruleBasedScore.score));
    assert.strictEqual(new Set(scores).size, 1);
  }
});

test("asking for millions of days is refused and does not freeze the server", async () => {
  for (const days of [2000000, "2000000", -1, "x"]) assert.strictEqual((await generate({ days })).status, 400, String(days));
  assert.strictEqual((await generate({ days: 365 })).status, 200);
  assert.ok((await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) })).ok);
});

const uploadFile = (name, text) => {
  const form = new FormData();
  form.append("file", new Blob([text]), name);
  return fetch(`${url}/api/stores/upload`, { method: "POST", body: form });
};

test("a JSON file with null in it is refused with a reason", async () => {
  for (const text of ["null", "[null]", '{"transactions":null}']) {
    const answer = await uploadFile("shop.json", text);
    assert.strictEqual(answer.status, 400, text);
    assert.ok((await answer.json()).error, text);
  }
});

test("the sample file the page offers can be uploaded and scored", async () => {
  const page = await (await fetch(url)).text();
  assert.ok(!/href="http:\/\/localhost/.test(page), "the sample link must work on any address");
  const sample = await (await fetch(`${url}/sample_merchant.csv`)).text();
  const answer = await uploadFile("sample_merchant.csv", sample);
  assert.strictEqual(answer.status, 200);
  const { storeId } = await answer.json();
  assert.strictEqual((await fetch(`${url}/api/stores/${storeId}/score`)).status, 200);
});

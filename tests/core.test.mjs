import test from "node:test";
import assert from "node:assert/strict";
import { generateIdea, validateInput, MODEL } from "../lib/idea.ts";

const input = {
  topic: "대학생 자투리 시간",
  constraints: "2명, 4주",
  categoryId: "project",
};
const good =
  (
    title = "틈새 캠퍼스",
    body = "짧은 시간에 할 수 있는 프로젝트를 제안합니다.",
  ) =>
  async (_url, init) => {
    assert.equal(new Headers(init.headers).get("x-goog-api-key"), "test-key");
    const request = JSON.parse(init.body);
    assert.equal(request.generationConfig.responseMimeType, "application/json");
    assert.ok(request.contents[0].parts[0].text.includes(input.constraints));
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify({ title, body }) }] },
        },
      ],
    });
  };
test("주제·조건 입력 검증 및 공백 정리", () => {
  assert.equal(validateInput({ ...input, topic: " 주제 " }).topic, "주제");
  for (const value of [
    null,
    {},
    { ...input, topic: "  " },
    { ...input, topic: "a".repeat(201) },
    { ...input, constraints: 4 },
    { ...input, categoryId: "other" },
  ])
    assert.throws(() => validateInput(value), { code: "INVALID_INPUT" });
});
test("키가 없으면 외부 호출을 하지 않는다", async () => {
  await assert.rejects(
    generateIdea(input, "", () => {
      throw Error("must not call");
    }),
    { code: "MODEL_NOT_READY" },
  );
});
test("성공 결과는 입력·모델·시각을 포함하고 재생성은 새 ID를 만든다", async () => {
  const a = await generateIdea(input, "test-key", good()),
    b = await generateIdea(input, "test-key", good());
  assert.notEqual(a.id, b.id);
  assert.equal(a.constraints, input.constraints);
  assert.equal(a.modelId, MODEL);
  assert.equal(a.savedAt, null);
  assert.ok(!isNaN(Date.parse(a.createdAt)));
});
test("제목이 비어 있으면 주제를 사용한다", async () => {
  assert.equal(
    (await generateIdea(input, "test-key", good(""))).title,
    input.topic,
  );
});
test("빈 본문·잘린 출력·안전 차단은 성공으로 처리하지 않는다", async () => {
  await assert.rejects(generateIdea(input, "test-key", good("title", "")), {
    code: "EMPTY_RESULT",
  });
  for (const data of [
    { candidates: [] },
    { promptFeedback: { blockReason: "SAFETY" } },
    {
      candidates: [
        { finishReason: "MAX_TOKENS", content: { parts: [{ text: "{}" }] } },
      ],
    },
  ])
    await assert.rejects(
      generateIdea(input, "test-key", async () => Response.json(data)),
      { code: "EMPTY_RESULT" },
    );
});
test("무료 한도·키 오류·서비스 오류를 구분한다", async () => {
  for (const [status, code] of [
    [429, "RATE_LIMITED"],
    [400, "INVALID_KEY"],
    [403, "INVALID_KEY"],
    [503, "GENERATION_FAILED"],
  ])
    await assert.rejects(
      generateIdea(
        input,
        "test-key",
        async () => new Response("", { status }),
        async () => {},
      ),
      { code },
    );
});
test("Gemini 일시 오류(503)는 짧게 다시 시도해 성공을 돌려준다", async () => {
  let calls = 0;
  const waits = [];
  const ok = good();
  const record = await generateIdea(
    input,
    "test-key",
    async (url, init) => {
      calls++;
      return calls < 3 ? new Response("busy", { status: 503 }) : ok(url, init);
    },
    async (ms) => waits.push(ms),
  );
  assert.equal(calls, 3);
  assert.deepEqual(waits, [700, 1800]);
  assert.equal(record.title, "틈새 캠퍼스");
});
test("키 오류·한도 초과는 다시 시도하지 않는다", async () => {
  for (const status of [400, 429]) {
    let calls = 0;
    await assert.rejects(
      generateIdea(
        input,
        "test-key",
        async () => {
          calls++;
          return new Response("", { status });
        },
        async () => {},
      ),
    );
    assert.equal(calls, 1);
  }
});
test("네트워크 실패는 재시도 가능한 연결 오류다", async () => {
  await assert.rejects(
    generateIdea(input, "test-key", async () => {
      throw new TypeError("network");
    }),
    { code: "MODEL_UNAVAILABLE" },
  );
});

import {
  parseClientId,
  parseIdeaId,
  validateRecord,
  validatePatch,
  parseListQuery,
  encodeCursor,
} from "../lib/ideas-api.ts";

const uuid = "3f1c2b7e-8a4d-4e2f-9b1a-2c3d4e5f6a7b";
const record = {
  ...input,
  id: uuid,
  title: "틈새 캠퍼스",
  body: "본문",
  modelId: MODEL,
  createdAt: "2026-11-11T01:02:03.000Z",
  savedAt: null,
};
test("ideas API: 브라우저 ID와 아이디어 ID는 UUID만 받는다", () => {
  assert.equal(parseClientId(uuid.toUpperCase()), uuid);
  for (const v of [null, "", "abc", "1; DROP TABLE ideas"])
    assert.throws(() => parseClientId(v), { code: "INVALID_CLIENT", status: 401 });
  assert.throws(() => parseIdeaId("../x"), { code: "NOT_FOUND", status: 404 });
});
test("ideas API: 기록 검증은 생성 결과 형식을 받고 잘못된 값은 거절한다", () => {
  const ok = validateRecord({ ...record, title: " 제목 ", extra: 1 });
  assert.equal(ok.title, "제목");
  assert.equal("extra" in ok, false);
  assert.equal(validateRecord({ ...record, savedAt: "2026-11-11T02:00:00Z" }).savedAt, "2026-11-11T02:00:00.000Z");
  for (const bad of [
    { ...record, id: "1" },
    { ...record, title: "" },
    { ...record, body: "a".repeat(10001) },
    { ...record, createdAt: "어제" },
    { ...record, savedAt: true },
    { ...record, topic: "" },
  ])
    assert.throws(() => validateRecord(bad), { code: "INVALID_INPUT" });
});
test("ideas API: 수정은 title·body·saved만 허용한다", () => {
  assert.deepEqual(validatePatch({ saved: true, title: " 새 제목 " }), { saved: true, title: "새 제목" });
  for (const bad of [{}, [], null, { ownerId: "x" }, { saved: "yes" }, { body: " " }])
    assert.throws(() => validatePatch(bad), { code: "INVALID_INPUT" });
});
test("ideas API: 목록 쿼리와 커서", () => {
  assert.deepEqual(parseListQuery(new URLSearchParams()), { saved: null, limit: 20, cursor: null });
  const cursor = encodeCursor(record);
  assert.deepEqual(parseListQuery(new URLSearchParams({ saved: "true", limit: "5", cursor })), {
    saved: true,
    limit: 5,
    cursor: { createdAt: record.createdAt, id: uuid },
  });
  for (const q of [{ limit: "0" }, { limit: "101" }, { limit: "2.5" }, { saved: "1" }, { cursor: "x" }])
    assert.throws(() => parseListQuery(new URLSearchParams(q)), { code: "INVALID_INPUT" });
});

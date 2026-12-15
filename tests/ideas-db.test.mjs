import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

// 라우트 코드를 그대로 실행한다. Worker 런타임만 주는 env에 메모리 D1을 연결하고,
// 번들러가 처리하던 확장자 없는 import를 .ts 파일로 찾아 준다.
const env = (globalThis.__testEnv = {});
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return {
        url: "data:text/javascript,export const env = globalThis.__testEnv;",
        shortCircuit: true,
      };
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      for (const suffix of [".ts", "/index.ts"]) {
        const url = new URL(specifier + suffix, context.parentURL);
        if (existsSync(fileURLToPath(url))) return next(url.href, context);
      }
    }
    return next(specifier, context);
  },
});

const ORIGIN = "https://notes.test";
const owner = crypto.randomUUID();
let mf, list, item;

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch: () => new Response(null) }",
    d1Databases: ["DB"],
  });
  env.DB = await mf.getD1Database("DB");
  list = await import("../app/api/ideas/route.ts");
  item = await import("../app/api/ideas/[id]/route.ts");
});
after(() => mf?.dispose());

const request = (method, path, { body, client = owner, origin } = {}) =>
  new Request(ORIGIN + path, {
    method,
    headers: {
      ...(client ? { "x-client-id": client } : {}),
      ...(origin ? { origin } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const create = (body, options) =>
  list.POST(request("POST", "/api/ideas", { body, ...options }));
const find = (query = "", options) =>
  list.GET(request("GET", `/api/ideas${query}`, options));
const on = (method, id, options) =>
  item[method](request(method, `/api/ideas/${id}`, options), {
    params: Promise.resolve({ id }),
  });
const record = (overrides = {}) => ({
  id: crypto.randomUUID(),
  categoryId: "project",
  topic: "대학생 자투리 시간",
  constraints: "2명, 4주",
  title: "틈새 캠퍼스",
  body: "아이디어 본문",
  modelId: "test",
  createdAt: "2026-12-01T00:00:00.000Z",
  savedAt: null,
  ...overrides,
});

test("ideas DB: 저장한 아이디어를 다시 조회하고 같은 id는 거절한다", async () => {
  const idea = record();
  const created = await create(idea);
  assert.equal(created.status, 201);
  const { idea: stored } = await (await on("GET", idea.id)).json();
  for (const key of Object.keys(idea)) assert.equal(stored[key], idea[key]);
  assert.ok(!("ownerId" in stored));
  assert.equal((await create(idea)).status, 409);
});

test("ideas DB: 제목·본문을 수정하고 저장 표시를 켜고 끈다", async () => {
  const idea = record();
  await create(idea);
  const patch = async (body) => {
    const response = await on("PATCH", idea.id, { body });
    assert.equal(response.status, 200);
    return (await response.json()).idea;
  };
  const edited = await patch({ title: "새 제목", body: "새 본문" });
  assert.equal(edited.title, "새 제목");
  assert.equal(edited.body, "새 본문");
  assert.equal(edited.savedAt, null);
  const saved = await patch({ saved: true });
  assert.ok(saved.savedAt);
  // 다시 저장해도 최초 저장 시각은 그대로다.
  assert.equal((await patch({ saved: true })).savedAt, saved.savedAt);
  assert.equal((await patch({ saved: false })).savedAt, null);
  const { idea: reread } = await (await on("GET", idea.id)).json();
  assert.equal(reread.title, "새 제목");
});

test("ideas DB: 삭제한 아이디어는 다시 조회되지 않는다", async () => {
  const idea = record();
  await create(idea);
  assert.equal((await on("DELETE", idea.id)).status, 204);
  assert.equal((await on("GET", idea.id)).status, 404);
  assert.equal((await on("DELETE", idea.id)).status, 404);
});

test("ideas DB: 다른 브라우저 ID로는 조회·수정·삭제할 수 없다", async () => {
  const idea = record();
  await create(idea);
  const client = crypto.randomUUID();
  assert.equal((await on("GET", idea.id, { client })).status, 404);
  const body = { title: "가로채기" };
  assert.equal((await on("PATCH", idea.id, { client, body })).status, 404);
  assert.equal((await on("DELETE", idea.id, { client })).status, 404);
  assert.deepEqual((await (await find("", { client })).json()).ideas, []);
  const { idea: kept } = await (await on("GET", idea.id)).json();
  assert.equal(kept.title, idea.title);
});

test("ideas DB: 목록은 최신순이고 커서로 빠짐없이 이어진다", async () => {
  const client = crypto.randomUUID();
  // 앞의 두 건은 생성 시각이 같아 id로 순서를 정해야 한다.
  const days = ["01", "01", "02", "03", "04"];
  const ideas = days.map((day, i) =>
    record({
      createdAt: `2026-12-${day}T00:00:00.000Z`,
      savedAt: i % 2 ? "2026-12-05T00:00:00.000Z" : null,
    }),
  );
  for (const idea of ideas)
    assert.equal((await create(idea, { client })).status, 201);
  const expected = [...ideas]
    .sort((a, b) =>
      (b.createdAt + b.id).localeCompare(a.createdAt + a.id, "en"),
    )
    .map((idea) => idea.id);
  const seen = [];
  let cursor = null;
  do {
    const query = `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const page = await (await find(query, { client })).json();
    seen.push(...page.ideas.map((idea) => idea.id));
    cursor = page.nextCursor;
  } while (cursor && seen.length < 10);
  assert.deepEqual(seen, expected);
  const saved = await (await find("?saved=true", { client })).json();
  assert.equal(saved.ideas.length, 2);
  const unsaved = await (await find("?saved=false", { client })).json();
  assert.equal(unsaved.ideas.length, 3);
});

test("ideas DB: 다른 사이트 요청과 브라우저 ID 없는 요청은 저장하지 않는다", async () => {
  const idea = record();
  const blocked = await create(idea, { origin: "https://evil.test" });
  assert.equal(blocked.status, 403);
  assert.equal((await create(idea, { client: null })).status, 401);
  assert.equal((await on("GET", idea.id)).status, 404);
});

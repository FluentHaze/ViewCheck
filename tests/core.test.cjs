const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const {
  url,
  viewport,
  project,
  key,
  match,
  difference,
  baselineEligible,
  reportMarkdown,
  Store,
} = require("../electron/core.cjs");
test("validates URLs without leaking or embedding credentials", () => {
  assert.equal(url("localhost:3000"), "http://localhost:3000/");
  assert.equal(url("https://example.test/a"), "https://example.test/a");
  for (const value of [
    "file:///tmp/test",
    "javascript:alert(1)",
    "https://name:pwd@example.test/",
    "x",
  ])
    assert.throws(() => url(value));
});
test("validates distinct viewport sizes and bounds", () => {
  assert.equal(key(viewport({ width: 390, height: 844 })), "390x844");
  assert.throws(() => viewport({ width: 100000, height: 844 }));
  assert.throws(() =>
    project({
      name: "a",
      url: "http://localhost",
      viewports: [
        { width: 390, height: 844 },
        { width: 390, height: 844 },
      ],
    }),
  );
});
test("comparison requires matching URL and successful viewport", () => {
  const a = {
    status: "success",
    url: "http://a/",
    viewport: { width: 390, height: 844 },
  };
  assert.equal(match(a, a), true);
  assert.equal(match(a, { ...a, url: "http://b/" }), false);
  assert.equal(match(a, { ...a, status: "failed" }), false);
  assert.equal(match(a, { ...a, finalUrl: "http://other/" }), false);
});
test("HTTP errors or missing captures cannot become baselines", () => {
  const r = { status: "success", httpStatus: 200 };
  assert(
    baselineEligible({ status: "complete", viewports: [1], results: [r] }),
  );
  assert(
    !baselineEligible({
      status: "complete",
      viewports: [1],
      results: [{ ...r, httpStatus: 500 }],
    }),
  );
  assert(
    !baselineEligible({ status: "complete", viewports: [1, 2], results: [r] }),
  );
});
test("actual channel threshold and diff dimensions", () => {
  const a = Buffer.from([10, 20, 30, 255, 0, 0, 0, 255]),
    b = Buffer.from([20, 22, 31, 255, 100, 0, 0, 255]);
  const diff = difference(a, b, 2, 1);
  assert.equal(diff.pixels, 1);
  assert.equal(diff.percent, 50);
  assert.deepEqual([...diff.bitmap.slice(4)], [96, 64, 237, 255]);
  assert.throws(() => difference(a, b, 3, 1));
});
test("persistent state is reopened; corrupt original is not overwritten", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "viewcheck-core-"));
  try {
    const s = new Store(dir);
    await s.init();
    s.state.projects.push(
      project({
        name: "demo",
        url: "http://localhost",
        viewports: [{ width: 390, height: 844 }],
      }),
    );
    await s.save();
    const next = new Store(dir);
    await next.init();
    assert.equal(next.state.projects[0].name, "demo");
    await fs.writeFile(next.file, "broken");
    await assert.rejects(() => new Store(dir).init());
    assert.equal(await fs.readFile(next.file, "utf8"), "broken");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("report escapes page text and includes matching image paths", () => {
  const v = { width: 390, height: 844, label: "手机" };
  const a = {
    url: "http://localhost/",
    status: "success",
    viewport: v,
    issues: [
      { kind: "overflow", message: "<x> [prompt](bad)", target: "body" },
    ],
  };
  const run = {
    url: a.url,
    createdAt: "2026-01-01",
    status: "complete",
    results: [a],
  };
  const report = reportMarkdown({ name: "demo" }, run, run);
  assert.match(report, /current-390x844\.png/);
  assert.match(report, /baseline-390x844\.png/);
  assert.match(report, /&lt;x&gt;/);
  assert.doesNotMatch(report, /<x>/);
});

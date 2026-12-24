const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const {
  selectMacAsset,
  newerMacVersion,
  MacUpdateDownload,
} = require("../electron/mac-update.cjs");
const {
  macInstallTarget,
  macReplacementScript,
  macInstallHelperScript,
} = require("../electron/mac-install.cjs");
const bytes = Buffer.from("test DMG bytes only");
const sha = (b) => crypto.createHash("sha512").update(b).digest("base64");
const info = (patch = {}) => ({
  version: "0.1.2",
  tag: "v0.1.2",
  files: [
    {
      url: "ViewCheck-0.1.2-mac-arm64.dmg",
      sha512: sha(bytes),
      size: bytes.length,
    },
  ],
  ...patch,
});
const create = async (fn) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vc-update-unit-"));
  try {
    await fn(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
};
test("version, fixed tag, architecture, exact filename, SHA512, explicit size and uniqueness all gate update", () => {
  assert.equal(newerMacVersion("0.1.2", "0.1.1"), true);
  for (const v of [
    "0.1.1",
    "0.1.0",
    "0.1.2-beta",
    "v0.1.2",
    "00.1.2",
    "9007199254740992.1.1",
  ])
    assert(!newerMacVersion(v, "0.1.1"));
  const asset = selectMacAsset(info(), "arm64", "0.1.1");
  assert.equal(
    asset.url,
    "https://github.com/FluentHaze/ViewCheck/releases/download/v0.1.2/ViewCheck-0.1.2-mac-arm64.dmg",
  );
  assert.equal(asset.size, bytes.length);
  const row = info().files[0];
  for (const patch of [
    { tag: "0.1.2" },
    { version: "0.1.1" },
    {
      files: [
        { ...row, url: "https://evil.test/ViewCheck-0.1.2-mac-arm64.dmg" },
      ],
    },
    { files: [{ ...row, size: undefined }] },
    { files: [{ ...row, size: 0 }] },
    { files: [{ ...row, size: 2 * 1024 ** 3 + 1 }] },
    { files: [{ ...row, sha512: "fake" }] },
    { files: [row, row] },
  ])
    assert.throws(() => selectMacAsset(info(patch), "arm64", "0.1.1"));
  assert.throws(() => selectMacAsset(info(), "x64", "0.1.1"));
});
test("strict trusted redirects and exact streaming digest, restore, reverify tamper", () =>
  create(async (root) => {
    let calls = [],
      progress = [];
    const downloader = new MacUpdateDownload(
      root,
      "arm64",
      "0.1.1",
      async (u) => {
        calls.push(u);
        return calls.length === 1
          ? new Response(null, {
              status: 302,
              headers: {
                location:
                  "https://release-assets.githubusercontent.com/object?signature=test",
              },
            })
          : new Response(bytes, {
              headers: { "content-length": String(bytes.length) },
            });
      },
      (p) => progress.push(p),
    );
    assert.equal(await downloader.download(info()), "0.1.2");
    assert.equal(calls.length, 2);
    assert.equal(progress.at(-1), 100);
    assert.deepEqual(
      await fs.readFile(await downloader.installerPath()),
      bytes,
    );
    const restored = new MacUpdateDownload(
      root,
      "arm64",
      "0.1.1",
      () => {
        throw Error("must not call network");
      },
      () => {},
    );
    assert.equal(await restored.restore(), "0.1.2");
    await fs.writeFile(
      await restored.installerPath(),
      Buffer.alloc(bytes.length),
    );
    await assert.rejects(restored.installerPath());
    assert.equal(await restored.restore(), undefined);
  }));
test("disallowed redirect, truncation, incorrect digest and oversize cannot stage DMG", () =>
  create(async (root) => {
    let calls = 0;
    const malicious = new MacUpdateDownload(
      root,
      "arm64",
      "0.1.1",
      async () => {
        calls++;
        return new Response(null, {
          status: 302,
          headers: { location: "https://github.com.evil.test/a" },
        });
      },
      () => {},
    );
    await assert.rejects(malicious.download(info()), /Untrusted/);
    assert.equal(calls, 1);
    for (const body of [
      bytes.subarray(0, bytes.length - 1),
      Buffer.alloc(bytes.length),
      Buffer.concat([bytes, Buffer.from("x")]),
    ]) {
      const d = new MacUpdateDownload(
        root,
        "arm64",
        "0.1.1",
        async () => new Response(body),
        () => {},
      );
      await assert.rejects(d.download(info()));
      await assert.rejects(d.installerPath());
    }
    assert(
      !(await fs.stat(path.join(root, "update.dmg")).then(
        () => true,
        () => false,
      )),
    );
    assert(
      !(await fs.readdir(root)).some((x) => x.startsWith("download.part")),
    );
  }));
test("mounted, relocated or invalid install targets rejected; helper has no privileged replacement", () => {
  assert.equal(
    macInstallTarget("/tmp/Test/ViewCheck.app/Contents/MacOS/ViewCheck"),
    "/tmp/Test/ViewCheck.app",
  );
  for (const v of [
    "/Volumes/ViewCheck/ViewCheck.app/Contents/MacOS/ViewCheck",
    "/private/tmp/AppTranslocation/a/ViewCheck.app/Contents/MacOS/ViewCheck",
    "/tmp/evil",
  ])
    assert.throws(() => macInstallTarget(v));
  const helper = macInstallHelperScript({
    root: "/tmp/viewcheck-install-TEST",
    destination: "/tmp/QA's Folder/ViewCheck.app",
    parentPid: 765,
    userData: "/tmp/qa profile",
    failureTitle: "failed",
    failureMessage: "test",
  });
  assert.match(helper, /launch-ok/);
  assert.match(helper, /nohup/);
  assert.doesNotMatch(helper, /administrator privileges|authorize.scpt/);
  const replacement = macReplacementScript(
    "/tmp/test'payload.app",
    "/tmp/qa/ViewCheck.app",
    "/tmp/signals",
  );
  assert.match(replacement, /previous.app/);
  assert.match(replacement, /launch-failed/);
});

test("multiarch release manifest selects only the matching Mac DMG", () => {
  const arm = {url: "ViewCheck-0.1.3-mac-arm64.dmg",sha512:sha(Buffer.from("arm")),size:3};
  const intel = {url: "ViewCheck-0.1.3-mac-x64.dmg",sha512:sha(Buffer.from("intel")),size:5};
  const merged={version:"0.1.3",tag:"v0.1.3",path:"ViewCheck-0.1.3-mac-arm64.zip",files:[arm,{...arm,url:"ViewCheck-0.1.3-mac-arm64.zip"},intel,{...intel,url:"ViewCheck-0.1.3-mac-x64.zip"}]};
  assert.equal(selectMacAsset(merged,"x64","0.1.2").sha512,intel.sha512);
  assert.equal(selectMacAsset(merged,"arm64","0.1.2").sha512,arm.sha512);
  assert.throws(()=>selectMacAsset({...merged,files:[arm]},"x64","0.1.2"));
  assert.throws(()=>selectMacAsset({...merged,files:[intel,intel]},"x64","0.1.2"));
});

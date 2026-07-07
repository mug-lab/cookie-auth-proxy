const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const { buildConfig } = require("../src/config");
const { compileSafeRegex } = require("../src/regex");
const {
  historyBodyFromBuffer,
  normalizeJsonOverride,
  normalizeStub,
} = require("../src/runtime");

describe("compileSafeRegex", () => {
  it("allows common API matching patterns", () => {
    assert.equal(compileSafeRegex("^/api/users/[^/]+$", "path").test("/api/users/123"), true);
    assert.equal(compileSafeRegex("^(active|pending)$", "status").test("active"), true);
    assert.equal(compileSafeRegex("^\\d{8}$", "digits").test("20260701"), true);
  });

  it("rejects patterns with nested quantified groups", () => {
    assert.throws(
      () => compileSafeRegex("^(a+)+$", "path"),
      /potentially unsafe regular expression/,
    );
    assert.throws(
      () => compileSafeRegex("^(.*)+$", "path"),
      /potentially unsafe regular expression/,
    );
  });

  it("rejects backreferences", () => {
    assert.throws(
      () => compileSafeRegex("^(a+)\\1$", "value"),
      /backreferences are not allowed/,
    );
  });
});

describe("safe regex integration", () => {
  it("rejects unsafe config patterns during config build", () => {
    assert.throws(
      () => buildConfig(["--config", "test/fixtures/unsafe-regex.config.json"]),
      /apiPathPatterns\[0\]/,
    );
  });

  it("rejects unsafe stub criteria during normalization", () => {
    assert.throws(
      () =>
        normalizeStub({
          pathPattern: "^/api/users$",
          queryParams: { name: "^(a+)+$" },
        }),
      /stub\.queryParams\.name/,
    );
  });

  it("ignores imported ids and rejects unsupported methods", () => {
    const stub = normalizeStub({
      id: "user-controlled-id",
      method: "POST",
      pathPattern: "^/api/users$",
    });
    const override = normalizeJsonOverride({
      id: "user-controlled-id",
      method: "PATCH",
      pathPattern: "^/api/users$",
    });

    assert.notEqual(stub.id, "user-controlled-id");
    assert.notEqual(override.id, "user-controlled-id");
    assert.equal(stub.method, "POST");
    assert.equal(override.method, "PATCH");
    assert.throws(
      () => normalizeStub({ method: "GET<script>", pathPattern: "^/api$" }),
      /unsupported HTTP method/,
    );
  });

  it("formats JSON stub bodies and rejects invalid JSON responses", () => {
    const stub = normalizeStub({
      pathPattern: "^/api/users$",
      bodyEncoding: "json",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: '{"ok":true}',
    });

    assert.equal(stub.body, '{\n  "ok": true\n}');
    assert.throws(
      () =>
        normalizeStub({
          pathPattern: "^/api/users$",
          bodyEncoding: "json",
          headers: { "content-type": "application/json" },
          body: '{"ok":true,',
        }),
      /stub\.body: invalid JSON body/,
    );
  });

  it("allows non JSON text stub bodies for non JSON content types", () => {
    const stub = normalizeStub({
      pathPattern: "^/api/plain$",
      bodyEncoding: "text",
      headers: { "content-type": "text/plain" },
      body: "plain text",
    });

    assert.equal(stub.body, "plain text");
  });

  it("prefers explicit body encoding over stale binary body fields", () => {
    const stub = normalizeStub({
      pathPattern: "^/api/users$",
      bodyEncoding: "json",
      body: '{"ok":true}',
      bodyBase64: "c3RhbGU=",
    });

    assert.equal(stub.bodyEncoding, "json");
    assert.equal(stub.bodyBase64, "");
    assert.equal(stub.body, '{\n  "ok": true\n}');
  });

  it("rejects non object JSON override values", () => {
    assert.throws(
      () =>
        normalizeJsonOverride({
          pathPattern: "^/api/users$",
          value: "not-object",
        }),
      /JSON override\.value: object JSON is required/,
    );
  });

  it("keeps only the newest history body bytes when body history is too large", () => {
    const historyBody = historyBodyFromBuffer(
      Buffer.from("0123456789", "utf8"),
      "text",
      4,
    );

    assert.equal(historyBody.responseBody, "6789");
    assert.equal(historyBody.responseBodySize, 10);
    assert.equal(historyBody.responseBodyStoredSize, 4);
    assert.equal(historyBody.responseBodyTruncated, true);
  });
});

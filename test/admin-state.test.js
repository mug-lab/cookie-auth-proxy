const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { describe, it } = require("node:test");

describe("admin history body cache", () => {
  it("reuses an open text body and fetches it again after release", async () => {
    let fetchCount = 0;
    const context = vm.createContext({
      document: {
        getElementById() {
          return null;
        },
      },
      fetch: async () => {
        fetchCount += 1;
        return {
          ok: true,
          async text() {
            return "complete body";
          },
        };
      },
      URL,
      window: {
        __COOKIE_AUTH_PROXY_CSRF__: "test-token",
      },
    });
    const source = fs.readFileSync(
      path.join(__dirname, "..", "src", "admin", "state.js"),
      "utf8",
    );
    vm.runInContext(source, context, { filename: "state.js" });

    const first = await vm.runInContext(
      'Promise.all([getOpenHistoryBodyText("7"), getOpenHistoryBodyText("7")])',
      context,
    );
    assert.equal(first[0], "complete body");
    assert.equal(first[1], "complete body");
    assert.equal(fetchCount, 1);

    vm.runInContext('releaseOpenHistoryBodyText("7")', context);
    assert.equal(
      await vm.runInContext('getOpenHistoryBodyText("7")', context),
      "complete body",
    );
    assert.equal(fetchCount, 2);
  });

  it("retains the body cache only while the history row stays open", () => {
    let openHistoryIds = ["7"];
    const context = vm.createContext({
      document: {
        getElementById() {
          return { innerHTML: "" };
        },
        querySelectorAll(selector) {
          if (selector === "#history details[open]") {
            return openHistoryIds.map((id) => ({ dataset: { id } }));
          }
          return [];
        },
      },
      fetch: async () => ({ ok: true }),
      URL,
      window: {
        __COOKIE_AUTH_PROXY_CSRF__: "test-token",
      },
    });
    ["state.js", "renderers.js"].forEach((filename) => {
      vm.runInContext(
        fs.readFileSync(
          path.join(__dirname, "..", "src", "admin", filename),
          "utf8",
        ),
        context,
        { filename },
      );
    });
    const item = {
      id: "7",
      status: 200,
      durationMs: 1,
      responseBodySize: 4,
    };
    vm.runInContext(
      'openHistoryBodyTexts.set("7", Promise.resolve("body")); historyRenderSignature = "all||7:1:200:1:4"',
      context,
    );

    context.item = item;
    vm.runInContext("renderHistory([item])", context);
    assert.equal(
      vm.runInContext('openHistoryBodyTexts.has("7")', context),
      true,
    );

    openHistoryIds = [];
    vm.runInContext("renderHistory([item])", context);
    assert.equal(
      vm.runInContext('openHistoryBodyTexts.has("7")', context),
      false,
    );
  });

  it("keeps a history action error available across rerenders", () => {
    const target = { textContent: "" };
    const context = vm.createContext({
      document: {
        getElementById() {
          return null;
        },
        querySelector() {
          return target;
        },
      },
      fetch: async () => ({ ok: true }),
      URL,
      window: {
        __COOKIE_AUTH_PROXY_CSRF__: "test-token",
      },
    });
    ["state.js", "editors.js", "renderers.js"].forEach((filename) => {
      vm.runInContext(
        fs.readFileSync(
          path.join(__dirname, "..", "src", "admin", filename),
          "utf8",
        ),
        context,
        { filename },
      );
    });

    vm.runInContext(
      'setHistoryActionError("9", "Stub failed: request too large")',
      context,
    );
    assert.equal(target.textContent, "Stub failed: request too large");
    assert.equal(
      vm.runInContext('historyActionErrors.get("9")', context),
      "Stub failed: request too large",
    );
    const rendered = vm.runInContext(
      `renderHistoryEntry({
        id: "9",
        at: "2026-07-29T00:00:00.000Z",
        method: "GET",
        path: "/large",
        status: 413,
        type: "proxy",
        durationMs: 1,
        responseBodyAvailable: true
      }, new Set())`,
      context,
    );
    assert.match(rendered, /Stub failed: request too large/);

    vm.runInContext('setHistoryActionError("9", "")', context);
    assert.equal(target.textContent, "");
    assert.equal(
      vm.runInContext('historyActionErrors.has("9")', context),
      false,
    );
  });
});

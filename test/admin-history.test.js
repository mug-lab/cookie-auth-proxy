const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { describe, it } = require("node:test");

const {
  addHistory,
  createRuntimeState,
  historyBodyFromBuffer,
  initializeHistoryBodyStore,
} = require("../src/runtime");
const { startAdminServer } = require("../src/server/admin-server");

describe("admin history body API", () => {
  it("keeps body data out of metadata and streams it only from the body endpoint", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-admin-history-"));
    const config = {
      adminHost: "127.0.0.1",
      adminPort: 0,
      adminCsrfToken: "test-token",
      historyBodyDir: path.join(tempDir, "history"),
      historyLimit: 10,
      maxAdminBodyBytes: 32 * 1024 * 1024,
      logLevel: "error",
      sensitiveHeaderNames: [],
      sensitiveCookieNames: [],
    };
    config.runtime = createRuntimeState(config);
    const store = initializeHistoryBodyStore(config);
    const server = startAdminServer(config);

    try {
      if (!server.listening) await once(server, "listening");
      const item = await addHistory(config, {
        type: "remote",
        method: "GET",
        path: "/api/full-json",
        origin: "https://api.invalid",
        status: 200,
        durationMs: 1,
        responseHeaders: {
          "content-type": "application/json; charset=utf-8",
        },
        ...historyBodyFromBuffer(
          Buffer.from('{"start":true,"end":"preserved"}', "utf8"),
          "text",
        ),
      });
      const filePath = store.pathFor(item.responseBodyFileName);
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const headers = { "x-csrf-token": config.adminCsrfToken };

      const detailResponse = await fetch(
        `${baseUrl}/admin/history/${item.id}`,
        { headers },
      );
      assert.equal(detailResponse.status, 200);
      const detail = await detailResponse.json();
      assert.equal(detail.responseBodyAvailable, true);
      assert.equal(detail.responseBodySize, 32);
      assert.equal("responseBodyFileName" in detail, false);
      assert.equal("responseBody" in detail, false);
      assert.equal("responseBodyBase64" in detail, false);

      const bodyResponse = await fetch(
        `${baseUrl}/admin/history/${item.id}/body`,
        { headers },
      );
      assert.equal(bodyResponse.status, 200);
      assert.equal(
        await bodyResponse.text(),
        '{"start":true,"end":"preserved"}',
      );

      const largeStubBody = "x".repeat(1024 * 1024 + 1);
      const stubResponse = await fetch(`${baseUrl}/admin/stubs`, {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          body: largeStubBody,
          bodyEncoding: "text",
          method: "GET",
          pathPattern: "^/api/large$",
        }),
      });
      assert.equal(stubResponse.status, 201);
      assert.equal((await stubResponse.json()).body.length, largeStubBody.length);

      config.maxAdminBodyBytes = 128;
      const tooLargeResponse = await fetch(`${baseUrl}/admin/stubs`, {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          body: "x".repeat(256),
          bodyEncoding: "text",
          method: "GET",
          pathPattern: "^/api/too-large$",
        }),
      });
      assert.equal(tooLargeResponse.status, 413);
      assert.match(
        (await tooLargeResponse.json()).error,
        /Admin request body is too large/,
      );

      const deleteResponse = await fetch(`${baseUrl}/admin/history`, {
        method: "DELETE",
        headers,
      });
      assert.equal(deleteResponse.status, 200);
      assert.equal(fs.existsSync(filePath), false);
    } finally {
      store.cleanupSync();
      if (server.listening) {
        server.close();
        await once(server, "close");
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

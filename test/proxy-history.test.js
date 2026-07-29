const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { describe, it } = require("node:test");

const { buildConfig } = require("../src/config");
const {
  createRuntimeState,
  initializeHistoryBodyStore,
} = require("../src/runtime");
const { startProxyServer } = require("../src/server/proxy-server");

describe("proxy history body storage", () => {
  it("stores complete JSON bodies from buffered and streamed responses", async () => {
    const bodies = {
      "/api/buffered": JSON.stringify({
        start: "buffered-start",
        values: Array.from({ length: 20 }, (_, index) => index),
        end: "buffered-end",
      }),
      "/api/streamed": JSON.stringify({
        start: "streamed-start",
        values: Array.from({ length: 200 }, (_, index) => `value-${index}`),
        end: "streamed-end",
      }),
      "/api/chunked": JSON.stringify({
        start: "chunked-start",
        values: Array.from({ length: 200 }, (_, index) => `chunk-${index}`),
        end: "chunked-end",
      }),
    };
    const upstream = http.createServer((req, res) => {
      const body = Buffer.from(bodies[req.url], "utf8");
      if (req.url === "/api/chunked") {
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
        });
        for (let index = 0; index < body.length; index += 127) {
          res.write(body.subarray(index, index + 127));
        }
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-length": body.length,
      });
      res.end(body);
    });
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-proxy-history-"));
    const upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;
    const config = buildConfig([
      "--api",
      upstreamOrigin,
      "--client",
      upstreamOrigin,
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--history-body-dir",
      path.join(tempDir, "history"),
    ]);
    config.maxResponseBodyRewriteBytes = 512;
    config.logLevel = "error";
    config.runtime = createRuntimeState(config);
    const store = initializeHistoryBodyStore(config);
    const proxy = startProxyServer(config);

    try {
      if (!proxy.listening) await once(proxy, "listening");
      const proxyOrigin = `http://127.0.0.1:${proxy.address().port}`;

      for (const requestPath of Object.keys(bodies)) {
        const response = await fetch(`${proxyOrigin}${requestPath}`);
        assert.equal(response.status, 200);
        assert.equal(await response.text(), bodies[requestPath]);
      }

      await waitFor(() => config.runtime.history.length === 3);
      for (const item of config.runtime.history) {
        assert.equal(
          fs.readFileSync(store.pathFor(item.responseBodyFileName), "utf8"),
          bodies[item.path],
        );
        assert.equal(item.responseBodySize, Buffer.byteLength(bodies[item.path]));
        assert.equal(item.responseBodyAvailable, true);
      }
      assert.equal(
        config.runtime.history.find((item) => item.path === "/api/streamed")
          .responseBodyRewriteSkipped,
        true,
      );
      assert.equal(
        config.runtime.history.find((item) => item.path === "/api/chunked")
          .responseBodyRewriteSkipped,
        true,
      );
    } finally {
      store.cleanupSync();
      await closeServer(proxy);
      await closeServer(upstream);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

/**
 * 非同期履歴保存の完了を短時間だけ待つ。
 */
async function waitFor(predicate) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for history");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * listen中のHTTPサーバを閉じる。
 */
async function closeServer(server) {
  if (!server.listening) return;
  server.close();
  await once(server, "close");
}

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");

const {
  GITIGNORE_CONTENT,
  HISTORY_MARKER_FILENAME,
  createHistoryBodyStore,
} = require("../src/history-store");
const {
  addHistory,
  clearHistory,
  createRuntimeState,
  historyBodyFromBuffer,
  initializeHistoryBodyStore,
} = require("../src/runtime");

describe("history body store", () => {
  it("clears stale files at startup and stores complete buffered and streamed bodies", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-history-"));
    const historyDir = path.join(tempDir, "history");
    fs.mkdirSync(historyDir);
    fs.writeFileSync(path.join(historyDir, ".gitignore"), GITIGNORE_CONTENT);
    fs.writeFileSync(
      path.join(historyDir, HISTORY_MARKER_FILENAME),
      "previous process marker",
    );
    fs.writeFileSync(path.join(historyDir, "stale.bin"), "stale");

    const store = createHistoryBodyStore(historyDir);
    try {
      assert.equal(fs.existsSync(path.join(historyDir, "stale.bin")), false);
      assert.equal(
        fs.readFileSync(path.join(historyDir, ".gitignore"), "utf8"),
        GITIGNORE_CONTENT,
      );

      const buffered = await store.writeBuffer(
        Buffer.from('{"message":"complete"}', "utf8"),
      );
      assert.equal(
        fs.readFileSync(store.pathFor(buffered.fileName), "utf8"),
        '{"message":"complete"}',
      );

      const recorder = store.createRecorder();
      recorder.stream.end(Buffer.from("streamed-complete-body", "utf8"));
      const streamed = await recorder.complete();
      assert.equal(
        fs.readFileSync(store.pathFor(streamed.fileName), "utf8"),
        "streamed-complete-body",
      );
    } finally {
      store.cleanupSync();
      assert.deepEqual(
        fs.readdirSync(historyDir).sort(),
        [".cookie-auth-proxy-history", ".gitignore"],
      );
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("deletes evicted and cleared history body files", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-history-"));
    const config = {
      historyBodyDir: path.join(tempDir, "history"),
      historyLimit: 1,
    };
    config.runtime = createRuntimeState(config);
    const store = initializeHistoryBodyStore(config);

    try {
      const first = await addHistory(config, {
        method: "GET",
        path: "/first",
        ...historyBodyFromBuffer(Buffer.from("first"), "text"),
      });
      const firstPath = store.pathFor(first.responseBodyFileName);
      assert.equal(fs.existsSync(firstPath), true);

      const second = await addHistory(config, {
        method: "GET",
        path: "/second",
        ...historyBodyFromBuffer(Buffer.from("second"), "text"),
      });
      assert.equal(config.runtime.history.length, 1);
      assert.equal(config.runtime.history[0].id, second.id);
      assert.equal(fs.existsSync(firstPath), false);
      assert.equal(
        fs.readFileSync(store.pathFor(second.responseBodyFileName), "utf8"),
        "second",
      );

      await clearHistory(config);
      assert.equal(config.runtime.history.length, 0);
      assert.deepEqual(
        fs.readdirSync(config.historyBodyDir).sort(),
        [".cookie-auth-proxy-history", ".gitignore"],
      );
    } finally {
      store.cleanupSync();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("refuses to clean a non-empty directory without its safety marker", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-history-"));
    const historyDir = path.join(tempDir, "history");
    fs.mkdirSync(historyDir);
    fs.writeFileSync(path.join(historyDir, "keep.txt"), "keep");

    try {
      assert.throws(
        () => createHistoryBodyStore(historyDir),
        /must be empty or contain its safety marker/,
      );
      assert.equal(fs.readFileSync(path.join(historyDir, "keep.txt"), "utf8"), "keep");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

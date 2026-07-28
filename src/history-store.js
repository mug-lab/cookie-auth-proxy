const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { finished } = require("node:stream/promises");

const GITIGNORE_FILENAME = ".gitignore";
const GITIGNORE_CONTENT = "*\n!.gitignore\n";
const HISTORY_MARKER_FILENAME = ".cookie-auth-proxy-history";

/**
 * 履歴Bodyをプロジェクト内の専用フォルダへ保存するストアを作る。
 * 起動時と終了時にはBodyファイルを削除し、管理用ファイルだけを残す。
 */
function createHistoryBodyStore(directory) {
  const rootDir = validateHistoryBodyDirectory(directory);
  initializeHistoryDirectory(rootDir);
  clearHistoryDirectorySync(rootDir);

  const activeStreams = new Set();

  return {
    rootDir,

    async writeBuffer(buffer) {
      const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
      const fileName = createBodyFileName();
      const filePath = bodyFilePath(rootDir, fileName);
      await fs.promises.writeFile(filePath, body, {
        flag: "wx",
        mode: 0o600,
      });
      return { fileName, size: body.length };
    },

    createRecorder() {
      const fileName = createBodyFileName();
      const filePath = bodyFilePath(rootDir, fileName);
      const stream = fs.createWriteStream(filePath, {
        flags: "wx",
        mode: 0o600,
      });
      activeStreams.add(stream);

      const completion = finished(stream).then(
        async () => {
          activeStreams.delete(stream);
          const stats = await fs.promises.stat(filePath);
          return { fileName, size: stats.size };
        },
        async (error) => {
          activeStreams.delete(stream);
          await removeFile(filePath);
          return { error, size: stream.bytesWritten || 0 };
        },
      );

      return {
        stream,
        complete() {
          return completion;
        },
        abort(error) {
          stream.destroy(error);
        },
      };
    },

    pathFor(fileName) {
      return bodyFilePath(rootDir, fileName);
    },

    async remove(fileName) {
      if (!fileName) return;
      await removeFile(bodyFilePath(rootDir, fileName));
    },

    async cleanup() {
      const streams = Array.from(activeStreams);
      streams.forEach((stream) => stream.destroy());
      await Promise.allSettled(
        streams.map((stream) => finished(stream)),
      );
      activeStreams.clear();
      clearHistoryDirectorySync(rootDir);
    },

    cleanupSync() {
      activeStreams.forEach((stream) => stream.destroy());
      activeStreams.clear();
      clearHistoryDirectorySync(rootDir);
    },
  };
}

/**
 * 設定された履歴フォルダが専用一時領域として安全に使えるか読み取りだけで検証する。
 */
function validateHistoryBodyDirectory(directory) {
  const configured = String(directory || "").trim();
  if (!configured) {
    throw new Error("historyBodyDir is required.");
  }

  const rootDir = path.resolve(process.cwd(), configured);
  const cwd = path.resolve(process.cwd());
  if (rootDir === cwd || rootDir === path.parse(rootDir).root) {
    throw new Error(
      "historyBodyDir must point to a dedicated subdirectory, not the project or filesystem root.",
    );
  }

  if (fs.existsSync(rootDir)) {
    const stats = fs.statSync(rootDir);
    if (!stats.isDirectory()) {
      throw new Error(`historyBodyDir is not a directory: ${rootDir}`);
    }
    assertExistingHistoryDirectoryIsSafe(rootDir);
  }

  return rootDir;
}

/**
 * 専用フォルダを作り、既存フォルダなら専用マーカーを確認する。
 */
function initializeHistoryDirectory(rootDir) {
  if (!fs.existsSync(rootDir)) {
    fs.mkdirSync(rootDir, { recursive: true });
  }

  fs.writeFileSync(
    path.join(rootDir, GITIGNORE_FILENAME),
    GITIGNORE_CONTENT,
    "utf8",
  );
  fs.writeFileSync(
    path.join(rootDir, HISTORY_MARKER_FILENAME),
    "cookie-auth-proxy temporary history body directory\n",
    "utf8",
  );
}

/**
 * 既存フォルダが空、初期生成直後、または専用マーカー付きであることを確認する。
 */
function assertExistingHistoryDirectoryIsSafe(rootDir) {
  const entries = fs.readdirSync(rootDir);
  const markerPath = path.join(rootDir, HISTORY_MARKER_FILENAME);
  const containsOnlyGitignore =
    entries.length === 1 && entries[0] === GITIGNORE_FILENAME;
  if (
    entries.length > 0 &&
    !containsOnlyGitignore &&
    !fs.existsSync(markerPath)
  ) {
    throw new Error(
      `historyBodyDir must be empty or contain its safety marker: ${rootDir}`,
    );
  }
}

/**
 * 専用フォルダ内の一時ファイルを削除する。
 */
function clearHistoryDirectorySync(rootDir) {
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (
      entry.name === GITIGNORE_FILENAME ||
      entry.name === HISTORY_MARKER_FILENAME ||
      !entry.isFile()
    ) {
      continue;
    }
    fs.rmSync(path.join(rootDir, entry.name), { force: true });
  }
}

/**
 * 推測できない履歴Bodyファイル名を作る。
 */
function createBodyFileName() {
  return `body-${crypto.randomUUID()}.bin`;
}

/**
 * ファイル名が履歴フォルダの外を参照しないことを確認する。
 */
function bodyFilePath(rootDir, fileName) {
  const normalized = path.basename(String(fileName || ""));
  if (!/^body-[0-9a-f-]+\.bin$/i.test(normalized)) {
    throw new Error("Invalid history body file name.");
  }
  return path.join(rootDir, normalized);
}

/**
 * 存在しないファイルも成功扱いで削除する。
 */
async function removeFile(filePath) {
  try {
    await fs.promises.rm(filePath, { force: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

module.exports = {
  GITIGNORE_CONTENT,
  HISTORY_MARKER_FILENAME,
  createHistoryBodyStore,
  validateHistoryBodyDirectory,
};

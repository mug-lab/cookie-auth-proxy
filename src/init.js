const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const { GITIGNORE_CONTENT } = require("./history-store");

const DEFAULT_CONFIG_FILENAME = "cookie-auth-proxy.config.json";
const DEFAULT_SUPPORT_DIR = "cookie-auth-proxy";

/**
 * initサブコマンドの引数を解析する。
 *
 * @param {string[]} argv initより後ろのCLI引数。
 * @returns {{configPath: string, force: boolean, supportDir?: string}} init実行設定。
 */
function parseInitArgs(argv) {
  const args = { _: [], force: false };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--force" || raw === "-f") {
      args.force = true;
      continue;
    }

    if (raw === "--config") {
      args.config = argv[i + 1];
      i += 1;
      continue;
    }

    if (raw.startsWith("--config=")) {
      args.config = raw.slice("--config=".length);
      continue;
    }

    if (raw === "--support-dir" || raw === "--data-dir") {
      args.supportDir = argv[i + 1];
      i += 1;
      continue;
    }

    if (raw.startsWith("--support-dir=")) {
      args.supportDir = raw.slice("--support-dir=".length);
      continue;
    }

    if (raw.startsWith("--data-dir=")) {
      args.supportDir = raw.slice("--data-dir=".length);
      continue;
    }

    args._.push(raw);
  }

  return {
    configPath: args.config || args._[0] || DEFAULT_CONFIG_FILENAME,
    force: args.force,
    supportDir: args.supportDir,
  };
}

/**
 * プロジェクトルート向けの設定ファイルを作成する。
 *
 * @param {string[]} argv initより後ろのCLI引数。
 * @returns {Promise<{configPath: string, supportPaths: string[]}>} 作成した設定ファイルと補助ファイルの絶対パス。
 */
async function initConfig(argv) {
  const options = parseInitArgs(argv);
  const supportDir = await resolveSupportDir(options.supportDir);
  const stubDir = toConfigPath(path.join(supportDir, "stubs"));
  const overrideDir = toConfigPath(path.join(supportDir, "overrides"));
  const historyDir = toConfigPath(path.join(supportDir, "history"));
  const schemaPath = toConfigPath(
    path.join(supportDir, "cookie-auth-proxy.schema.json"),
  );
  const targetPath = path.resolve(process.cwd(), options.configPath);
  const sourcePath = path.join(
    __dirname,
    "..",
    "cookie-auth-proxy.config.example.json",
  );
  const files = [
    {
      sourcePath,
      targetPath,
      displayPath: options.configPath,
    },
    {
      sourcePath: path.join(__dirname, "..", "stubs", "README.md"),
      targetPath: path.resolve(process.cwd(), stubDir, "README.md"),
      displayPath: toConfigPath(path.join(stubDir, "README.md")),
    },
    {
      sourcePath: path.join(__dirname, "..", "overrides", "README.md"),
      targetPath: path.resolve(process.cwd(), overrideDir, "README.md"),
      displayPath: toConfigPath(path.join(overrideDir, "README.md")),
    },
    {
      sourcePath: path.join(__dirname, "cookie-auth-proxy.schema.json"),
      targetPath: path.resolve(process.cwd(), schemaPath),
      displayPath: schemaPath,
    },
    {
      content: GITIGNORE_CONTENT,
      targetPath: path.resolve(process.cwd(), historyDir, ".gitignore"),
      displayPath: toConfigPath(path.join(historyDir, ".gitignore")),
    },
  ];

  files.forEach((file) => assertCanCopyInitFile(file, options.force));
  copyConfigFile({
    sourcePath,
    targetPath,
    schemaPath,
    startupStubImportDir: stubDir,
    startupOverrideImportDir: overrideDir,
    historyBodyDir: historyDir,
  });
  files.slice(1).forEach(copyInitFile);

  return {
    configPath: targetPath,
    supportPaths: files.slice(1).map((file) => file.targetPath),
  };
}

/**
 * stubs/overridesを作成する親フォルダを決める。
 */
async function resolveSupportDir(inputDir) {
  if (inputDir !== undefined) return normalizeSupportDir(inputDir);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return DEFAULT_SUPPORT_DIR;

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(
      `Destination folder for stubs/overrides/history [${DEFAULT_SUPPORT_DIR}]: `,
    );
    return normalizeSupportDir(answer);
  } finally {
    rl.close();
  }
}

/**
 * 入力された補助ファイル用フォルダをconfig向けの相対パスへ正規化する。
 */
function normalizeSupportDir(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return DEFAULT_SUPPORT_DIR;
  if (path.isAbsolute(trimmed)) {
    throw new Error("Support directory must be relative to the project root.");
  }

  return toConfigPath(path.normalize(trimmed));
}

/**
 * initで配布するテンプレートファイルをコピーできる状態か確認する。
 */
function assertCanCopyInitFile({ targetPath, displayPath }, force) {
  if (fs.existsSync(targetPath) && !force) {
    throw new Error(
      `${displayPath} already exists. Use --force to overwrite it.`,
    );
  }
}

/**
 * 設定テンプレートを読み込み、stubs/overridesの初期パスを書き換えて保存する。
 */
function copyConfigFile({
  sourcePath,
  targetPath,
  startupStubImportDir,
  startupOverrideImportDir,
  historyBodyDir,
  schemaPath,
}) {
  const config = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  config.$schema = toConfigPath(
    path.relative(path.dirname(targetPath), path.resolve(process.cwd(), schemaPath)),
  );
  config.startupStubImportDir = startupStubImportDir;
  config.startupOverrideImportDir = startupOverrideImportDir;
  config.historyBodyDir = historyBodyDir;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(`${targetPath}`, `${JSON.stringify(config, null, 2)}\n`);
}

/**
 * initで配布するテンプレートファイルをコピーする。
 */
function copyInitFile({ sourcePath, targetPath, content }) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (content !== undefined) {
    fs.writeFileSync(targetPath, content, "utf8");
  } else {
    fs.copyFileSync(sourcePath, targetPath);
  }
}

/**
 * Windowsでもconfigにはスラッシュ区切りで保存する。
 */
function toConfigPath(value) {
  return value.split(path.sep).join("/");
}

module.exports = { DEFAULT_CONFIG_FILENAME, DEFAULT_SUPPORT_DIR, initConfig };

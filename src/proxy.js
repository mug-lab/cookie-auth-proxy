#!/usr/bin/env node

const crypto = require("node:crypto");
const { buildConfig } = require("./config");
const {
  doctor,
  dryRun,
  formatDoctorReports,
  hasDoctorError,
} = require("./diagnostics");
const { initConfig } = require("./init");
const {
  cleanupHistoryBodyStore,
  cleanupHistoryBodyStoreSync,
  createRuntimeState,
  initializeHistoryBodyStore,
} = require("./runtime");
const { startAdminServer } = require("./server/admin-server");
const { startProxyServer } = require("./server/proxy-server");
const { version } = require("../package.json");

/**
 * CLIエントリポイント。
 * 機能本体はサブモジュールへ分離し、起動時の問題を追いやすくしている。
 */
async function main() {
  const argv = process.argv.slice(2);
  if (shouldShowVersion(argv)) {
    console.log(version);
    return;
  }

  if (shouldShowHelp(argv)) {
    console.log(helpText(argv[0]));
    return;
  }

  if (argv[0] === "init") {
    const result = await initConfig(argv.slice(1));
    console.log(`Created ${result.configPath}`);
    result.supportPaths.forEach((filePath) =>
      console.log(`Created ${filePath}`),
    );
    return;
  }

  if (argv[0] === "doctor") {
    const reports = await doctor(argv.slice(1));
    formatDoctorReports(reports).forEach((line) => console.log(line));
    process.exitCode = hasDoctorError(reports) ? 1 : 0;
    return;
  }

  if (argv.includes("--dry-run")) {
    dryRun(argv.filter((entry) => entry !== "--dry-run")).forEach((line) =>
      console.log(line),
    );
    return;
  }

  const config = buildConfig(argv);
  config.adminCsrfToken = crypto.randomBytes(32).toString("base64url");
  config.runtime = createRuntimeState(config);
  initializeHistoryBodyStore(config);
  registerHistoryBodyCleanup(config);

  startProxyServer(config);
  startAdminServer(config);
}

/**
 * 通常終了とCtrl+Cのどちらでも履歴Body一時ファイルを削除する。
 */
function registerHistoryBodyCleanup(config) {
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try {
      await cleanupHistoryBodyStore(config);
    } catch (error) {
      console.error(`Failed to clean history body files: ${error.message}`);
    }
  };

  process.once("exit", () => {
    if (cleaned) return;
    cleaned = true;
    try {
      cleanupHistoryBodyStoreSync(config);
    } catch (error) {
      console.error(`Failed to clean history body files: ${error.message}`);
    }
  });
  process.once("SIGINT", async () => {
    await cleanup();
    process.exit(130);
  });
  process.once("SIGTERM", async () => {
    await cleanup();
    process.exit(143);
  });
}

/**
 * バージョン表示だけで終了するCLI指定か判定する。
 */
function shouldShowVersion(argv) {
  return argv.length === 1 && (argv[0] === "--version" || argv[0] === "-v");
}

/**
 * ヘルプ表示だけで終了するCLI指定か判定する。
 */
function shouldShowHelp(argv) {
  return (
    argv.includes("--help") ||
    argv.includes("-h")
  );
}

/**
 * サブコマンドに応じたCLIヘルプ本文を返す。
 */
function helpText(command) {
  if (command === "init") {
    return [
      "Usage: cookie-auth-proxy init [configPath] [options]",
      "",
      "Create a project config file and support folders.",
      "",
      "Options:",
      "  --config <path>        Config file path. Default: cookie-auth-proxy.config.json",
      "  --support-dir <path>   Folder for stubs, overrides, history, and schema files.",
      "  --force, -f            Overwrite existing files.",
      "  --help, -h             Show this help.",
    ].join("\n");
  }

  if (command === "doctor") {
    return [
      "Usage: cookie-auth-proxy doctor [options]",
      "",
      "Check config, import folders, ports, and API origin settings.",
      "",
      "Options:",
      "  --config <path>        Config file path.",
      "  --api <origin>         API origin for validation.",
      "  --api-request-origin <origin>",
      "                         Origin/Referer sent to the API. Blank follows API origin.",
      "  --client <origin>      Client dev server origin.",
      "  --host <host>          Proxy listen host.",
      "  --port <port>          Proxy listen port.",
      "  --admin-host <host>    Admin UI listen host.",
      "  --admin-port <port>    Admin UI listen port.",
      "  --allow-remote-access  Allow non-loopback listen hosts.",
      "  --help, -h             Show this help.",
    ].join("\n");
  }

  return [
    "Usage: cookie-auth-proxy [apiOrigin] [options]",
    "       cookie-auth-proxy init [configPath] [options]",
    "       cookie-auth-proxy doctor [options]",
    "",
    "Local development proxy for cookie-authenticated web apps.",
    "",
    "Options:",
    "  --config <path>        Config file path.",
    "  --api <origin>         API origin. Also accepted as the first positional argument.",
    "  --api-request-origin <origin>",
    "                         Origin/Referer sent to the API. Blank follows API origin.",
    "  --client <origin>      Client dev server origin.",
    "  --cookie <cookie>      Cookie header injected into API requests.",
    "  --host <host>          Proxy listen host. Default: localhost",
    "  --port <port>          Proxy listen port. Default: 4300",
    "  --admin-host <host>    Admin UI listen host. Default: localhost",
    "  --admin-port <port>    Admin UI listen port. Default: 4301",
    "  --allow-remote-access  Allow non-loopback listen hosts.",
    "  --startup-stub-import-dir <path>",
    "                         Folder loaded as stubs on startup.",
    "  --startup-override-import-dir <path>",
    "                         Folder loaded as JSON Overrides on startup.",
    "  --history-body-dir <path>",
    "                         Git-ignored folder used for temporary history bodies.",
    "  --server-app-path <path>",
    "                         Path opened by the admin UI Open Server App button.",
    "  --logLevel <silent|error|info|debug>",
    "                         Log level. Default: info",
    "  --dry-run              Validate config and startup imports, then exit.",
    "  --version, -v          Show version.",
    "  --help, -h             Show this help.",
    "",
    "Examples:",
    "  cookie-auth-proxy --config cookie-auth-proxy.config.json",
    "  cookie-auth-proxy https://test-api.invalid",
    "  cookie-auth-proxy init --support-dir tools/cookie-auth-proxy",
    "  cookie-auth-proxy doctor --config cookie-auth-proxy.config.json",
  ].join("\n");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

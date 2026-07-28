const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { buildConfig } = require("./config");
const { validateHistoryBodyDirectory } = require("./history-store");
const { createRuntimeState } = require("./runtime");

/**
 * 起動せずに設定と起動時Importを検証する。
 */
function validateStartup(argv) {
  const config = buildConfig(argv);
  config.runtime = createRuntimeState(config);
  return config;
}

/**
 * dry-runコマンドの結果を標準出力向けに作る。
 */
function dryRun(argv) {
  const config = validateStartup(argv);
  return [
    "Dry run OK.",
    `Proxy: ${config.publicOriginUrl.origin}`,
    `Client: ${config.clientOriginUrl.origin}`,
    `API: ${config.apiOriginUrl ? config.apiOriginUrl.origin : "(not set)"}`,
    `API Request Origin: ${
      config.apiRequestOriginUrl ? config.apiRequestOriginUrl.origin : "(not set)"
    }`,
    `Stubs: ${config.runtime.stubs.length}`,
    `JSON Overrides: ${config.runtime.jsonOverrides.length}`,
  ];
}

/**
 * 設定、Importフォルダ、port空きなどを診断する。
 */
async function doctor(argv) {
  const reports = [];
  let config;
  try {
    config = validateStartup(argv);
    reports.push(ok("config", "Configuration can be loaded."));
  } catch (error) {
    reports.push(fail("config", error.message));
    return reports;
  }

  reports.push(...checkImportDirectory("stubs", config.startupStubImportDir));
  reports.push(
    ...checkImportDirectory("overrides", config.startupOverrideImportDir),
  );
  reports.push(...checkHistoryBodyDirectory(config.historyBodyDir));
  reports.push(await checkPort("proxy port", config.listenHost, config.listenPort));
  reports.push(await checkPort("admin port", config.adminHost, config.adminPort));

  if (!config.apiOriginUrl) {
    reports.push(warn("api origin", "API origin is not set yet."));
  } else {
    reports.push(ok("api origin", config.apiOriginUrl.origin));
  }

  if (!config.apiRequestOriginUrl) {
    reports.push(warn("api request origin", "API request origin is not set yet."));
  } else {
    reports.push(ok("api request origin", config.apiRequestOriginUrl.origin));
  }

  if (config.apiOriginAllowedPatterns.length === 0) {
    reports.push(
      warn(
        "api origin allowlist",
        "apiOriginAllowedPatterns is empty. Consider restricting API origins.",
      ),
    );
  } else {
    reports.push(ok("api origin allowlist", "Allowlist is configured."));
  }

  return reports;
}

/**
 * 履歴Body一時フォルダが起動時の安全確認を通るか検証する。
 */
function checkHistoryBodyDirectory(directory) {
  try {
    const resolved = validateHistoryBodyDirectory(directory);
    const suffix = fs.existsSync(resolved) ? "" : " (will be created)";
    return [ok("history body directory", `${directory}${suffix}`)];
  } catch (error) {
    return [fail("history body directory", error.message)];
  }
}

/**
 * 診断結果を表示用の文字列へ変換する。
 */
function formatDoctorReports(reports) {
  return reports.map((report) => `${report.level} ${report.name}: ${report.message}`);
}

/**
 * 診断結果にエラーが含まれるか判定する。
 */
function hasDoctorError(reports) {
  return reports.some((report) => report.level === "ERROR");
}

/**
 * 起動時Importフォルダの存在とJSONファイル数を確認する。
 */
function checkImportDirectory(name, directory) {
  if (!directory) return [warn(name, "Import directory is not configured.")];
  const resolved = path.resolve(process.cwd(), directory);
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return [fail(name, `${directory} exists but is not a directory.`)];
    }
    const jsonCount = fs
      .readdirSync(resolved, { withFileTypes: true })
      .filter(
        (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".json"),
      ).length;
    return [ok(name, `${directory} (${jsonCount} JSON files)`)];
  } catch (error) {
    if (error.code === "ENOENT") {
      return [warn(name, `${directory} does not exist yet.`)];
    }
    return [fail(name, `${directory}: ${error.message}`)];
  }
}

/**
 * portが空いているか確認する。
 */
function checkPort(name, host, port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", (error) => {
      resolve(fail(name, `${host}:${port} is not available (${error.code}).`));
    });
    server.once("listening", () => {
      server.close(() => resolve(ok(name, `${host}:${port} is available.`)));
    });
    server.listen(port, host);
  });
}

/**
 * OK診断結果を作る。
 */
function ok(name, message) {
  return { level: "OK", name, message };
}

/**
 * WARN診断結果を作る。
 */
function warn(name, message) {
  return { level: "WARN", name, message };
}

/**
 * ERROR診断結果を作る。
 */
function fail(name, message) {
  return { level: "ERROR", name, message };
}

module.exports = {
  doctor,
  dryRun,
  formatDoctorReports,
  hasDoctorError,
  validateStartup,
};

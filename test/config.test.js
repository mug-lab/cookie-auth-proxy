const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const {
  buildConfig,
  getActiveApiCookie,
  setApiCookie,
  setApiOrigin,
} = require("../src/config");

const ENV_KEYS = [
  "PROXY_HOST",
  "PROXY_PORT",
  "CLIENT_ORIGIN",
  "API_ORIGIN",
  "API_REQUEST_ORIGIN",
  "API_COOKIE",
  "STARTUP_STUB_IMPORT_DIR",
  "STARTUP_OVERRIDE_IMPORT_DIR",
  "HISTORY_BODY_DIR",
  "SERVER_APP_PATH",
  "ADMIN_HOST",
  "ADMIN_PORT",
  "ALLOW_REMOTE_ACCESS",
  "LOG_LEVEL",
];

function withoutProxyEnv(callback) {
  const backup = Object.fromEntries(
    ENV_KEYS.map((key) => [key, process.env[key]]),
  );
  ENV_KEYS.forEach((key) => delete process.env[key]);

  try {
    callback();
  } finally {
    ENV_KEYS.forEach((key) => {
      if (backup[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = backup[key];
      }
    });
  }
}

describe("buildConfig", () => {
  it("normalizes CLI origins and ports", () => {
    withoutProxyEnv(() => {
      const config = buildConfig([
        "--client",
        "http://localhost:5173/client/path",
        "--api",
        "https://api.invalid/base/path",
        "--host",
        "127.0.0.1",
        "--port",
        "4310",
      ]);

      assert.equal(config.clientOrigin, "http://localhost:5173");
      assert.equal(config.clientOriginUrl.origin, "http://localhost:5173");
      assert.equal(config.apiOrigin, "https://api.invalid");
      assert.equal(config.apiOriginUrl.origin, "https://api.invalid");
      assert.equal(config.apiRequestOrigin, "");
      assert.equal(config.apiRequestOriginUrl.origin, "https://api.invalid");
      assert.equal(config.publicOriginUrl.origin, "http://127.0.0.1:4310");
      assert.equal(config.historyBodyDir, "cookie-auth-proxy/history");
      assert.equal(config.maxAdminBodyBytes, 32 * 1024 * 1024);
    });
  });

  it("accepts a history body directory from CLI", () => {
    withoutProxyEnv(() => {
      const config = buildConfig(["--history-body-dir", "tools/history"]);
      assert.equal(config.historyBodyDir, "tools/history");
    });
  });

  it("can use a separate API request origin", () => {
    withoutProxyEnv(() => {
      const config = buildConfig([
        "--api",
        "https://api.invalid",
        "--api-request-origin",
        "https://app.invalid/path",
      ]);

      assert.equal(config.apiOrigin, "https://api.invalid");
      assert.equal(config.apiRequestOrigin, "https://app.invalid");
      assert.equal(config.apiRequestOriginUrl.origin, "https://app.invalid");
    });
  });

  it("compiles location header query override rules", () => {
    withoutProxyEnv(() => {
      const config = buildConfig([
        "--config",
        "test/fixtures/location-query-overrides.config.json",
      ]);

      assert.equal(config.locationHeaderQueryOverrideRules.length, 1);
      assert.match(
        "https://login.invalid/start",
        config.locationHeaderQueryOverrideRules[0].locationMatcher,
      );
      assert.match(
        "/auth/login",
        config.locationHeaderQueryOverrideRules[0].pathMatcher,
      );
    });
  });

  it("requires an explicit flag before binding to non-localhost hosts", () => {
    withoutProxyEnv(() => {
      assert.throws(
        () => buildConfig(["--host", "0.0.0.0"]),
        /--allow-remote-access/,
      );

      const config = buildConfig([
        "--host",
        "0.0.0.0",
        "--allow-remote-access",
      ]);
      assert.equal(config.listenHost, "0.0.0.0");
      assert.equal(config.allowRemoteAccess, true);
    });
  });
});

describe("runtime config setters", () => {
  it("rejects API origins outside the allowlist", () => {
    const config = {
      apiOriginAllowedMatchers: [/^https:\/\/allowed\.invalid$/],
    };

    assert.throws(
      () => setApiOrigin(config, "https://blocked.invalid"),
      /API origin is not allowed/,
    );

    setApiOrigin(config, "https://allowed.invalid/path?ignored=true");
    assert.equal(config.apiOrigin, "https://allowed.invalid");
  });

  it("prefers the runtime API cookie over the configured default", () => {
    const config = { apiCookie: "sessionId=config" };

    assert.equal(getActiveApiCookie(config), "sessionId=config");
    setApiCookie(config, "sessionId=runtime");
    assert.equal(getActiveApiCookie(config), "sessionId=runtime");
  });
});

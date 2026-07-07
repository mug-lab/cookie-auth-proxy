const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { describe, it } = require("node:test");
const { version } = require("../package.json");

const cliPath = path.resolve(__dirname, "..", "src", "proxy.js");

function runCli(args) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
  });
}

describe("CLI help", () => {
  it("prints top-level help", () => {
    const result = runCli(["--help"]);

    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: cookie-auth-proxy \[apiOrigin\]/);
    assert.match(result.stdout, /cookie-auth-proxy init/);
    assert.match(result.stdout, /--dry-run/);
    assert.equal(result.stderr, "");
  });

  it("prints init help", () => {
    const result = runCli(["init", "--help"]);

    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: cookie-auth-proxy init/);
    assert.match(result.stdout, /--support-dir/);
    assert.equal(result.stderr, "");
  });

  it("prints doctor help", () => {
    const result = runCli(["doctor", "--help"]);

    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: cookie-auth-proxy doctor/);
    assert.match(result.stdout, /--allow-remote-access/);
    assert.equal(result.stderr, "");
  });

  it("prints package version", () => {
    const result = runCli(["--version"]);

    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), version);
    assert.equal(result.stderr, "");
  });
});

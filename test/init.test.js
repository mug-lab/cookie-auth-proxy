const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");

const { initConfig } = require("../src/init");

describe("initConfig", () => {
  it("creates config, support readmes, and a workspace schema", async () => {
    const cwd = process.cwd();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cap-init-"));
    try {
      process.chdir(tempDir);

      const result = await initConfig(["--support-dir", "tools/proxy"]);
      const config = JSON.parse(
        fs.readFileSync("cookie-auth-proxy.config.json", "utf8"),
      );

      assert.equal(config.$schema, "tools/proxy/cookie-auth-proxy.schema.json");
      assert.equal(config.startupStubImportDir, "tools/proxy/stubs");
      assert.equal(config.startupOverrideImportDir, "tools/proxy/overrides");
      assert.equal(config.historyBodyDir, "tools/proxy/history");
      assert.ok(fs.existsSync("tools/proxy/cookie-auth-proxy.schema.json"));
      assert.ok(fs.existsSync("tools/proxy/stubs/README.md"));
      assert.ok(fs.existsSync("tools/proxy/overrides/README.md"));
      assert.equal(fs.readFileSync("tools/proxy/history/.gitignore", "utf8"), "*\n!.gitignore\n");
      assert.equal(result.supportPaths.length, 4);
    } finally {
      process.chdir(cwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

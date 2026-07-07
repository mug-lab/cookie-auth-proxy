const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const rootDir = path.resolve(__dirname, "..");

function collectJavaScriptFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectJavaScriptFiles(fullPath);
    return entry.isFile() && entry.name.endsWith(".js") ? [fullPath] : [];
  });
}

describe("static security checks", () => {
  it("does not use dynamic code execution in shipped source", () => {
    const sourceFiles = collectJavaScriptFiles(path.join(rootDir, "src"));
    const bannedPatterns = [
      /\beval\s*\(/,
      /\bFunction\s*\(/,
      /require\s*\(\s*["']node:child_process["']\s*\)/,
      /require\s*\(\s*["']child_process["']\s*\)/,
    ];

    const violations = sourceFiles.flatMap((file) => {
      const source = fs.readFileSync(file, "utf8");
      return bannedPatterns
        .filter((pattern) => pattern.test(source))
        .map((pattern) => `${path.relative(rootDir, file)} matches ${pattern}`);
    });

    assert.deepEqual(violations, []);
  });
});

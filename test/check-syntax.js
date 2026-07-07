const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const rootDir = path.resolve(__dirname, "..");
const targetDirs = ["src", "test"];

function collectJavaScriptFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectJavaScriptFiles(fullPath);
    return entry.isFile() && entry.name.endsWith(".js") ? [fullPath] : [];
  });
}

const files = targetDirs.flatMap((directory) =>
  collectJavaScriptFiles(path.join(rootDir, directory)),
);

files.forEach((file) => {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
});

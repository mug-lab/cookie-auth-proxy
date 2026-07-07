/**
 * バイト列をブラウザのダウンロードとして保存する。
 */
function downloadBytes(filename, bytes, contentType) {
  const blob = new Blob([bytes], {
    type: contentType || "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * オブジェクトを整形済みJSONファイルとしてダウンロードする。
 */
function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * FileオブジェクトをUTF-8テキストとして読み込む。
 */
function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/**
 * ヘッダーオブジェクトからcontent-typeを大文字小文字を無視して取得する。
 */
function contentTypeOf(headers) {
  const found = Object.entries(headers || {}).find(
    ([key]) => key.toLowerCase() === "content-type",
  );
  return found ? String(found[1]).split(";")[0] : "application/octet-stream";
}

/**
 * 履歴レスポンス本文を保存するファイル名を作る。
 */
function historyBodyFilename(item) {
  const pathPart =
    String(item.path || "response")
      .replace(/[?#].*$/, "")
      .replace(/[^a-z0-9._-]+/gi, "_")
      .replace(/^_+|_+$/g, "") || "response";
  return (
    pathPart + extensionFromContentType(contentTypeOf(item.responseHeaders))
  );
}

/**
 * クエリ文字列を除いたパス部分を取り出す。
 */
function pathnameOf(path) {
  try {
    return new URL(String(path || "/"), "http://local.proxy").pathname;
  } catch {
    return String(path || "/").replace(/[?#].*$/, "");
  }
}

/**
 * 履歴の値を完全一致用の正規表現文字列オブジェクトへ変換する。
 */
function regexObjectFromValues(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      Array.isArray(entry)
        ? entry.map((item) => "^" + escapeRegExp(String(item)) + "$")
        : "^" + escapeRegExp(String(entry)) + "$",
    ]),
  );
}

/**
 * content-typeからダウンロードファイルの拡張子を推定する。
 */
function extensionFromContentType(contentType) {
  const map = {
    "application/pdf": ".pdf",
    "application/zip": ".zip",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "application/octet-stream": ".bin",
  };
  return map[contentType] || ".bin";
}

/**
 * 文字列を正規表現リテラル相当として扱えるようエスケープする。
 */
function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

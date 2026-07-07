/**
 * 履歴表示やStub作成時に認証情報を残さないためのマスク/除外処理。
 */

/**
 * 設定値のヘッダ名配列を小文字Setへ正規化する。
 */
function sensitiveHeaderSet(config) {
  return new Set(
    (config.sensitiveHeaderNames || []).map((name) =>
      String(name).trim().toLowerCase(),
    ),
  );
}

/**
 * 設定値のCookie名配列をSetへ正規化する。
 */
function sensitiveCookieSet(config) {
  return new Set(
    (config.sensitiveCookieNames || []).map((name) => String(name).trim()),
  );
}

/**
 * 指定ヘッダ名がセンシティブ扱いか判定する。
 */
function isSensitiveHeaderName(config, name) {
  return sensitiveHeaderSet(config).has(String(name).toLowerCase());
}

/**
 * 共有・表示向けにセンシティブヘッダ値をマスクする。
 */
function maskSensitiveHeaders(headers, config) {
  if (!headers || typeof headers !== "object") return {};
  const sensitiveHeaders = sensitiveHeaderSet(config);

  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => {
      const lowerName = String(name).toLowerCase();
      if (sensitiveHeaders.has(lowerName)) {
        return [name, maskHeaderValue(value)];
      }
      if (lowerName === "cookie" || lowerName === "set-cookie") {
        return [name, maskCookieHeaderValue(value, config)];
      }
      return [name, value];
    }),
  );
}

/**
 * Stub作成時にセンシティブヘッダ自体を除外する。
 */
function omitSensitiveHeaders(headers, config) {
  if (!headers || typeof headers !== "object") return {};
  const sensitiveHeaders = sensitiveHeaderSet(config);

  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !sensitiveHeaders.has(String(name).toLowerCase()),
    ),
  );
}

/**
 * Cookieヘッダ内の指定Cookie値だけをマスクする。
 */
function maskSensitiveCookieHeader(headerValue, config) {
  const sensitiveCookies = sensitiveCookieSet(config);
  if (sensitiveCookies.size === 0) return headerValue;

  return String(headerValue || "")
    .split(";")
    .map((part) => {
      const trimmed = part.trim();
      const index = trimmed.indexOf("=");
      if (index === -1) return trimmed;
      const name = trimmed.slice(0, index).trim();
      return sensitiveCookies.has(name) ? `${name}=***` : trimmed;
    })
    .join("; ");
}

/**
 * Cookie系ヘッダ値を文字列/配列どちらでもCookie名単位でマスクする。
 */
function maskCookieHeaderValue(value, config) {
  return Array.isArray(value)
    ? value.map((entry) => maskSensitiveCookieHeader(entry, config))
    : maskSensitiveCookieHeader(value, config);
}

/**
 * ヘッダ値の形を保ったまま固定値へ置き換える。
 */
function maskHeaderValue(value) {
  return Array.isArray(value) ? value.map(() => "***") : "***";
}

module.exports = {
  isSensitiveHeaderName,
  maskSensitiveCookieHeader,
  maskSensitiveHeaders,
  omitSensitiveHeaders,
};

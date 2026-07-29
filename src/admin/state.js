/**
 * ID指定でDOM要素を取得する短縮関数。
 */
const $ = (id) => document.getElementById(id);
const adminCsrfToken = window.__COOKIE_AUTH_PROXY_CSRF__ || "";
let runtimeSnapshot = {
  clientOrigin: "",
  apiOrigin: "",
  apiRequestOrigin: "",
  apiCookie: "",
};
let historyFilter = "all";
let pathFilter = "";
let lastHistory = [];
let lastStubs = [];
let lastOverrides = [];
let historyRenderSignature = "";
const historyDetails = new Map();
const openHistoryBodyTexts = new Map();
const historyActionErrors = new Map();
const dirtyNewStubIds = new Set();
const dirtyNewOverrideIds = new Set();
let allStubsEnabled = true;
let allJsonOverridesEnabled = true;
let pendingImportMode = "append";
let pendingOverrideImportMode = "append";
let serverAppPath = "/";
let apiOriginAllowedPatterns = [];
let sensitiveHeaderNames = [];
let cookieValuesVisible = false;
let proxyOrigin = "http://localhost:4300";
let stubFilter = "";
let overrideFilter = "";

/**
 * 管理APIへJSONリクエストを送り、失敗時はレスポンス本文からエラー内容を復元する。
 */
async function api(path, options) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options && options.headers ? options.headers : {}),
      "x-csrf-token": adminCsrfToken,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    try {
      throw new Error(JSON.parse(body).error || body);
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(body);
      throw error;
    }
  }
  return res.json();
}

/**
 * 履歴Bodyを必要になった時だけ管理APIから取得する。
 */
async function historyBodyResponse(id) {
  const res = await fetch(`/admin/history/${id}/body`, {
    headers: {
      "x-csrf-token": adminCsrfToken,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    try {
      throw new Error(JSON.parse(body).error || body);
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(body);
      throw error;
    }
  }
  return res;
}

/**
 * 履歴BodyをUTF-8テキストとして取得する。
 */
async function getHistoryBodyText(id) {
  return (await historyBodyResponse(id)).text();
}

/**
 * 開いている履歴詳細のテキストBodyを再描画時にも再利用する。
 */
async function getOpenHistoryBodyText(id) {
  const key = String(id);
  if (!openHistoryBodyTexts.has(key)) {
    const request = getHistoryBodyText(id).catch((error) => {
      openHistoryBodyTexts.delete(key);
      throw error;
    });
    openHistoryBodyTexts.set(key, request);
  }
  return openHistoryBodyTexts.get(key);
}

/**
 * 履歴詳細を閉じたときにテキストBodyキャッシュを解放する。
 */
function releaseOpenHistoryBodyText(id) {
  openHistoryBodyTexts.delete(String(id));
}

/**
 * 履歴Bodyをバイト列として取得する。
 */
async function getHistoryBodyBytes(id) {
  return new Uint8Array(await (await historyBodyResponse(id)).arrayBuffer());
}

/**
 * 管理画面の状態、ルール、履歴をサーバから再取得して描画する。
 */
async function load() {
  const state = await api("/admin/state");
  $("listen").textContent =
    "Proxy " +
    state.listen +
    " / Client " +
    state.clientOrigin +
    " / Admin " +
    state.adminOrigin;
  proxyOrigin = state.listen;
  $("clientOrigin").value = state.clientOrigin;
  $("apiOrigin").value = state.apiOrigin;
  $("apiRequestOrigin").value = state.apiRequestOrigin || "";
  $("apiRequestOrigin").placeholder = state.effectiveApiRequestOrigin
    ? `Blank: use ${state.effectiveApiRequestOrigin}`
    : "Blank: use API Origin";
  renderCookieRows(parseCookieHeader(state.apiCookie || ""));
  $("adminNotice").textContent = state.adminNotice || "";
  $("adminNotice").classList.toggle(
    "hidden",
    !state.adminNotice || !state.adminNotice.trim(),
  );
  apiOriginAllowedPatterns = state.apiOriginAllowedPatterns || [];
  sensitiveHeaderNames = state.sensitiveHeaderNames || [];
  serverAppPath = state.serverAppPath || "/";
  runtimeSnapshot = {
    clientOrigin: $("clientOrigin").value,
    apiOrigin: $("apiOrigin").value,
    apiRequestOrigin: $("apiRequestOrigin").value,
    apiCookie: currentCookieHeader(),
  };
  updateApplyState();
  $("cookieNote").textContent = state.hasCookie
    ? "API Cookie is active."
    : "No API cookie is active.";
  allStubsEnabled = Boolean(state.stubsEnabled);
  $("stubsEnabled").checked = allStubsEnabled;
  allJsonOverridesEnabled = Boolean(state.jsonOverridesEnabled);
  $("jsonOverridesEnabled").checked = allJsonOverridesEnabled;
  renderStubs(state.stubs);
  renderOverrides(state.jsonOverrides || []);
  lastHistory = await api("/admin/history?summary=1");
  renderHistory(lastHistory);
}

/**
 * Runtime設定のApplyボタン活性状態を更新する。
 */
function updateApplyState() {
  const clientOriginError = validateClientOrigin($("clientOrigin").value);
  const originError = validateApiOrigin($("apiOrigin").value);
  const apiRequestOriginError = validateApiRequestOrigin(
    $("apiRequestOrigin").value,
  );
  $("clientOriginError").textContent = clientOriginError;
  $("apiOriginError").textContent = originError;
  $("apiRequestOriginError").textContent = apiRequestOriginError;
  $("saveState").disabled =
    Boolean(clientOriginError) ||
    Boolean(originError) ||
    Boolean(apiRequestOriginError) ||
    ($("clientOrigin").value === runtimeSnapshot.clientOrigin &&
      $("apiOrigin").value === runtimeSnapshot.apiOrigin &&
      $("apiRequestOrigin").value === runtimeSnapshot.apiRequestOrigin &&
      currentCookieHeader() === runtimeSnapshot.apiCookie);
}

/**
 * Client Origin入力値がURLとして正しいか検証する。
 */
function validateClientOrigin(value) {
  try {
    const origin = new URL(value).origin;
    if (origin === "null") throw new Error("origin is null");
    return "";
  } catch {
    return "Enter a valid client origin.";
  }
}

/**
 * API Origin入力値がURLとして正しく許可パターンに一致するか検証する.
 */
function validateApiOrigin(value) {
  if (!String(value || "").trim()) return "";

  let origin;
  try {
    origin = new URL(value).origin;
    if (origin === "null") throw new Error("origin is null");
  } catch {
    return "Enter a valid API origin.";
  }

  if (apiOriginAllowedPatterns.length === 0) return "";
  try {
    return apiOriginAllowedPatterns.some((pattern) =>
      compileSafeRegex(pattern, "apiOriginAllowedPatterns").test(origin),
    )
      ? ""
      : "This API origin is not allowed by the configured whitelist.";
  } catch {
    return "API origin whitelist configuration is invalid.";
  }
}

/**
 * API Request Origin入力値が空またはURLとして正しいか検証する。
 */
function validateApiRequestOrigin(value) {
  if (!String(value || "").trim()) return "";

  try {
    const origin = new URL(value).origin;
    if (origin === "null") throw new Error("origin is null");
    return "";
  } catch {
    return "Enter a valid API request origin, or leave it blank.";
  }
}

/**
 * 管理画面内の正規表現を、明らかに危険な形だけ拒否してからRegExpへ変換する。
 */
function compileSafeRegex(pattern, label) {
  assertSafeRegexPattern(pattern, label);
  return new RegExp(pattern);
}

/**
 * ReDoSにつながりやすい正規表現を軽量検査する。
 */
function assertSafeRegexPattern(pattern, label) {
  const value = String(pattern);
  if (value.length > 1000) {
    throw new Error(`${label}: pattern is too long.`);
  }
  if (/(^|[^\\])\\(?:[1-9]\d*|k<[^>]+>)/.test(value)) {
    throw new Error(`${label}: backreferences are not allowed.`);
  }
  if (hasNestedQuantifier(value)) {
    throw new Error(`${label}: nested quantified groups are not allowed.`);
  }
}

/**
 * (a+)+ や (.*)+ のような形を検出する。
 */
function hasNestedQuantifier(pattern) {
  const source = stripCharacterClassesAndEscapes(pattern);
  return /\((?:\?:|\?=|\?!|\?<=|\?<!)?[^)]*(?:[+*]|\{\d+(?:,\d*)?\})[^)]*\)(?:[+*?]|\{\d+(?:,\d*)?\})/.test(
    source,
  );
}

/**
 * 構造検査の誤検知を減らすため、文字クラスとエスケープ済み文字をプレースホルダ化する。
 */
function stripCharacterClassesAndEscapes(pattern) {
  let result = "";
  let inClass = false;

  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\") {
      result += "x";
      i += 1;
      continue;
    }
    if (inClass) {
      if (char === "]") {
        inClass = false;
        result += "x";
      }
      continue;
    }
    if (char === "[") {
      inClass = true;
      result += "x";
      continue;
    }
    result += char;
  }

  return result;
}

/**
 * Cookieヘッダー文字列を、管理画面で編集しやすい名前/値の行配列へ分解する。
 */
function parseCookieHeader(header) {
  return String(header || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf("=");
      if (index === -1) return { name: part, value: "" };
      return {
        name: part.slice(0, index).trim(),
        value: part.slice(index + 1).trim(),
      };
    });
}

/**
 * Cookie行エディタを現在のCookie配列から描画する。
 */
function renderCookieRows(cookies) {
  const rows = cookies.length ? cookies : [{ name: "", value: "" }];
  $("cookieRows").innerHTML = rows
    .map((cookie) => cookieRowHtml(cookie))
    .join("");
  updateCookieVisibility();
}

/**
 * Cookie 1行分のHTMLを作る。
 */
function cookieRowHtml(cookie) {
  return `
    <div class="cookie-row">
      <input data-cookie-name placeholder="Name" value="${escapeAttr(cookie.name)}">
      <input data-cookie-value placeholder="Value" type="${cookieValuesVisible ? "text" : "password"}" value="${escapeAttr(cookie.value)}">
      <button type="button" title="Show or hide this value" onclick="toggleCookieRowVisible(event)">View</button>
      <button type="button" class="danger" title="Remove cookie" onclick="removeCookieRow(event)">&#128465;</button>
    </div>`;
}

/**
 * Cookie行エディタの現在値をCookieヘッダー文字列へ戻す。
 */
function currentCookieHeader() {
  return Array.from(document.querySelectorAll(".cookie-row"))
    .map((row) => ({
      name: row.querySelector("[data-cookie-name]").value.trim(),
      value: row.querySelector("[data-cookie-value]").value.trim(),
    }))
    .filter((cookie) => cookie.name)
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
}

/**
 * Cookie行を1つ追加する。
 */
function addCookieRow(name = "", value = "") {
  $("cookieRows").insertAdjacentHTML(
    "beforeend",
    cookieRowHtml({ name, value }),
  );
  updateApplyState();
}

/**
 * Cookie値入力欄のpassword/text表示を全行まとめて反映する。
 */
function updateCookieVisibility() {
  document.querySelectorAll("[data-cookie-value]").forEach((input) => {
    input.type = cookieValuesVisible ? "text" : "password";
  });
  $("toggleCookieValues").textContent = cookieValuesVisible
    ? "Hide Values"
    : "Show Values";
}

/**
 * Cookie値の全体表示/マスク表示を切り替える。
 */
function toggleCookieValuesVisible() {
  cookieValuesVisible = !cookieValuesVisible;
  updateCookieVisibility();
}

/**
 * 指定行のCookie値だけ表示/マスク表示を切り替える。
 */
function toggleCookieRowVisible(event) {
  event.preventDefault();
  const input = event.currentTarget
    .closest(".cookie-row")
    .querySelector("[data-cookie-value]");
  input.type = input.type === "password" ? "text" : "password";
  flash(event.currentTarget);
}

/**
 * Cookie行を削除する。最後の1行を消した場合は空行を残す。
 */
function removeCookieRow(event) {
  event.preventDefault();
  const row = event.currentTarget.closest(".cookie-row");
  row.remove();
  if (!document.querySelector(".cookie-row")) addCookieRow();
  updateApplyState();
}

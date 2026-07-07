const MAX_PATTERN_LENGTH = 1000;

/**
 * ユーザー入力の正規表現を、明らかに危険な形だけ拒否してからRegExpへ変換する。
 * 完全なReDoS防止ではなく、ローカル開発用設定の事故を減らすための軽量ガード。
 */
function compileSafeRegex(pattern, label) {
  assertSafeRegexPattern(pattern, label);
  try {
    return new RegExp(pattern);
  } catch (error) {
    const wrapped = new Error(`${label}: invalid regular expression.`);
    wrapped.statusCode = 400;
    wrapped.cause = error;
    throw wrapped;
  }
}

/**
 * 危険度が高い正規表現パターンを拒否する。
 */
function assertSafeRegexPattern(pattern, label) {
  const value = String(pattern);

  if (value.length > MAX_PATTERN_LENGTH) {
    throwRegexError(label, "pattern is too long.");
  }

  if (hasBackreference(value)) {
    throwRegexError(label, "backreferences are not allowed.");
  }

  if (hasNestedQuantifier(value)) {
    throwRegexError(label, "nested quantified groups are not allowed.");
  }
}

/**
 * \1 や \k<name> のようなバックリファレンスを検出する。
 */
function hasBackreference(pattern) {
  return /(^|[^\\])\\(?:[1-9]\d*|k<[^>]+>)/.test(pattern);
}

/**
 * (a+)+ や (.*)+ のような、バックトラックが爆発しやすい形を検出する。
 */
function hasNestedQuantifier(pattern) {
  const source = stripCharacterClassesAndEscapes(pattern);
  const groupWithInnerQuantifierThenOuterQuantifier =
    /\((?:\?:|\?=|\?!|\?<=|\?<!)?[^)]*(?:[+*]|\{\d+(?:,\d*)?\})[^)]*\)(?:[+*?]|\{\d+(?:,\d*)?\})/;

  return groupWithInnerQuantifierThenOuterQuantifier.test(source);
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
 * 管理APIで入力エラーとして返せるErrorを投げる。
 */
function throwRegexError(label, reason) {
  const error = new Error(`${label}: potentially unsafe regular expression: ${reason}`);
  error.statusCode = 400;
  throw error;
}

module.exports = { assertSafeRegexPattern, compileSafeRegex };

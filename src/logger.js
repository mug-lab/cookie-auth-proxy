/**
 * プロキシ、管理サーバ、runtime読み込みで共通利用する最小限のロガー。
 * logLevelはconfigに持たせ、各モジュールへloggerインスタンスを配らずに
 * ログ出力量を調整できるようにしている。
 *
 * @param {object} config マージ済みプロキシ設定。
 * @param {"silent"|"error"|"info"|"debug"} level ログ重要度。
 * @param {...unknown} parts consoleへ渡すログ要素。
 */
function log(config, level, ...parts) {
  const rank = { silent: 0, error: 1, info: 2, debug: 3 };
  if ((rank[config.logLevel] || rank.info) < rank[level]) return;

  const stream = level === "error" ? console.error : console.log;
  stream(`[${new Date().toISOString()}]`, ...parts);
}

module.exports = { log };

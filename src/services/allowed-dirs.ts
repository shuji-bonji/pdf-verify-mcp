/**
 * ツールの引数で読んでよいフォルダー（0.36.0、pdf-writer-mcp 0.34.0 の allowed-dirs と同じ規則）。
 *
 * 環境変数 `PDF_VERIFY_ALLOWED_DIRS`（OS のパスの区切り文字で区切る）か、設定ファイル
 * `$XDG_CONFIG_HOME/pdf-agent-stack/config.json` の `allowedDirs`（pdf-reader-mcp・
 * pdf-writer-mcp と共有）に書いたフォルダーの中だけを読む。**設定は必須**で、どちらにも
 * 無ければ、`file_path` を伴う呼び出しをすべて断る。
 *
 * `file_path` は、シンボリックリンクを解いた実際のパスが、許可したフォルダー（これも実際のパス）と
 * 同じか、その下にあるときだけ通す。ファイルを開く前、存在を確かめる前に判定する。
 *
 * 環境変数・設定ファイルに書かれたパス（信頼アンカー・veraPDF など）は確かめない。
 * サーバーを起動した人が書いた値で、LLM が渡す引数とは扱いを分ける。
 *
 * 対象外: 確かめてから読むまでの間にリンクの先を差し替えること（同じマシンで別のプロセスを
 * 動かせる相手）。
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PdfVerifyError } from '../utils/error-handler.js';
import { expandHome, readListSetting } from './local-config.js';

export const ALLOWED_DIRS_ENV = 'PDF_VERIFY_ALLOWED_DIRS';
/** 設定ファイルのキー（3 サーバーで共有） */
export const ALLOWED_DIRS_KEY = 'allowedDirs';

export interface AllowedDirs {
  /** 設定があるか。無ければ、パスを伴う呼び出しはすべて断る */
  configured: boolean;
  /** 使える項目（実際のパス） */
  dirs: string[];
  /** 使えない項目（相対パス・存在しない・フォルダーでない）。書かれたまま */
  ignored: string[];
  source?: 'env' | 'config';
  configPath: string;
  configError?: string;
}

/** 環境変数 → 設定ファイルの順に読む。呼ぶたびに読み直す */
export function resolveAllowedDirs(env: NodeJS.ProcessEnv = process.env): AllowedDirs {
  const setting = readListSetting(ALLOWED_DIRS_ENV, ALLOWED_DIRS_KEY, env);
  const base = {
    configPath: setting.configPath,
    ...(setting.configError !== undefined ? { configError: setting.configError } : {}),
  };
  if (setting.items === undefined) return { configured: false, dirs: [], ignored: [], ...base };

  const dirs: string[] = [];
  const ignored: string[] = [];
  for (const item of setting.items) {
    const d = expandHome(item.trim());
    try {
      if (!isAbsolute(d) || !statSync(d).isDirectory()) {
        ignored.push(item);
        continue;
      }
      const real = realpathSync(d);
      if (!dirs.includes(real)) dirs.push(real);
    } catch {
      ignored.push(item);
    }
  }
  return { configured: true, dirs, ignored, source: setting.source, ...base };
}

/**
 * パスの実際の場所。存在しなければ、存在する最も近い親の実際のパスに残りをつなぐ。
 * 比べるためだけの値で、応答には書かない（リンクの先をもらさないため）
 */
function realLocation(p: string): string {
  let current = resolve(p);
  const rest: string[] = [];
  for (;;) {
    if (existsSync(current)) {
      try {
        return join(realpathSync(current), ...rest);
      } catch {
        return join(current, ...rest);
      }
    }
    const parent = dirname(current);
    if (parent === current) return join(current, ...rest);
    rest.unshift(basename(current));
    current = parent;
  }
}

function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** パスが許可したフォルダーの中か。設定が無ければ常に false */
export function isPathAllowed(p: string, allowed: AllowedDirs): boolean {
  if (!allowed.configured) return false;
  const real = realLocation(p);
  return allowed.dirs.some((d) => isWithin(real, d));
}

function howToSet(allowed: AllowedDirs): string {
  return (
    `Set ${ALLOWED_DIRS_ENV} (absolute folders separated by "${delimiter}") when starting the server, ` +
    `or write {"${ALLOWED_DIRS_KEY}": ["/absolute/folder"]} to ${allowed.configPath} ` +
    '(use the config file when the server is installed as a plugin; the key is shared with pdf-reader-mcp and pdf-writer-mcp).'
  );
}

/** 許可したフォルダーの外なら PdfVerifyError（INVALID_ARGUMENT）を投げる */
export function assertPathAllowed(
  argument: string,
  path: string,
  allowed: AllowedDirs = resolveAllowedDirs(),
): void {
  if (isPathAllowed(path, allowed)) return;
  if (!allowed.configured) {
    throw new PdfVerifyError(
      `${argument} "${path}" was refused: no folder is allowed for this server to read.`,
      'INVALID_ARGUMENT',
      'Since 0.36.0 this server reads files only inside folders the user allows, and none is set. ' +
        `${howToSet(allowed)} Ask the user to do this; do not look for another path.`,
      'ALLOWED_DIRS_NOT_SET',
      undefined,
      { argument, path, allowedDirs: [], configPath: allowed.configPath },
    );
  }
  throw new PdfVerifyError(
    `${argument} "${path}" is outside the folders this server may read.`,
    'INVALID_ARGUMENT',
    `This server only reads files inside the folders listed in ${ALLOWED_DIRS_ENV} ` +
      `(or "${ALLOWED_DIRS_KEY}" in ${allowed.configPath}). Use a path inside one of them, or ask the user to add the folder; ` +
      'do not look for another path to get around it.',
    'OUTSIDE_ALLOWED_DIRS',
    undefined,
    { argument, path, allowedDirs: allowed.dirs },
  );
}

/** 起動時に標準エラーへ書く文（設定が無いときは、目立つ形で） */
export function allowedDirsStartupNote(allowed: AllowedDirs = resolveAllowedDirs()): string {
  if (!allowed.configured) {
    return [
      '',
      '================================================================',
      `!! ${ALLOWED_DIRS_ENV} is not set, and the config file has no "${ALLOWED_DIRS_KEY}".`,
      '!! Every tool call that reads a file will be REFUSED.',
      `!! Set ${ALLOWED_DIRS_ENV}=/absolute/folder${delimiter}/another/folder in the server's env,`,
      `!! or write {"${ALLOWED_DIRS_KEY}": ["/absolute/folder"]} to ${allowed.configPath}`,
      '!! (plugin installs: use the config file).',
      ...(allowed.configError
        ? [`!! The config file could not be read: ${allowed.configError}`]
        : []),
      '================================================================',
      '',
    ].join('\n');
  }
  const where =
    allowed.source === 'config'
      ? `"${ALLOWED_DIRS_KEY}" in ${allowed.configPath}`
      : ALLOWED_DIRS_ENV;
  const ignored =
    allowed.ignored.length > 0
      ? ` Ignored (not an absolute path to an existing folder): ${allowed.ignored.join(', ')}.`
      : '';
  return allowed.dirs.length > 0
    ? `Files are read only inside (${where}): ${allowed.dirs.join(', ')}.${ignored}`
    : `!! ${where} has no usable folder: every tool call that reads a file will be refused.${ignored}`;
}

/** `initialize` の instructions の先頭に置く文。使える項目があれば空 */
export function allowedDirsNotice(allowed: AllowedDirs = resolveAllowedDirs()): string {
  if (allowed.configured && allowed.dirs.length > 0) return '';
  return `IMPORTANT — NOT CONFIGURED: no folder is allowed for this server to read, so every tool call will be refused (validate_clauses included, since it reads file_path). Tell the user to set ${ALLOWED_DIRS_ENV} (absolute folders) in the server's env, or to write {"${ALLOWED_DIRS_KEY}": ["/absolute/folder"]} to ${allowed.configPath} (plugin installs: use the config file; the key is shared with pdf-reader-mcp and pdf-writer-mcp), then restart the client.

`;
}

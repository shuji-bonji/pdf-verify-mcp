/**
 * 起動した人が決める設定の読み方（環境変数と設定ファイル）。
 *
 * 場所や信頼に関わる値（許可フォルダー・信頼アンカー・信頼する OCSP レスポンダー・
 * 接続を許す社内ホスト）は、LLM がツールの引数で渡すものではなく、サーバーを起動した人が
 * 環境変数か設定ファイル `$XDG_CONFIG_HOME/pdf-agent-stack/config.json` に書く（0.36.0）。
 * 設定ファイルは pdf-reader-mcp・pdf-writer-mcp と共有する。環境変数が設定ファイルより優先する。
 * 呼び出しのたびに読み直す（設定ファイルを直せば再起動なしで効く）。
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/** 設定ファイルの場所を変える環境変数（pdf-reader-mcp・pdf-writer-mcp と共通） */
export const CONFIG_PATH_ENV = 'PDF_AGENT_STACK_CONFIG';

export function expandHome(p: string): string {
  if (p === '~') return homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return join(homedir(), p.slice(2));
  return p;
}

/** 設定ファイルの場所 */
export function configFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env[CONFIG_PATH_ENV]?.trim();
  if (explicit) return expandHome(explicit);
  const base = env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config');
  return join(base, 'pdf-agent-stack', 'config.json');
}

/** ホストが置き換えなかった `${VAR}` がそのまま渡ってきたか */
export function isUnexpanded(v: string): boolean {
  return /^\$\{[^}]*\}$|^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v.trim());
}

export interface ConfigFile {
  /** 読めた JSON のオブジェクト。無い・読めないときは undefined */
  values?: Record<string, unknown>;
  path: string;
  /** ファイルはあるが読めなかった理由（JSON の誤りなど） */
  error?: string;
}

export function readConfigFile(env: NodeJS.ProcessEnv = process.env): ConfigFile {
  const path = configFilePath(env);
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { values: parsed as Record<string, unknown>, path };
    }
    return { path, error: 'the config file is not a JSON object' };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    return err.code === 'ENOENT' ? { path } : { path, error: err.message };
  }
}

/** 文字列か文字列の配列を、文字列の配列にする。それ以外は undefined */
export function stringList(v: unknown): string[] | undefined {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return undefined;
}

export interface Setting {
  /** 値。どちらにも無ければ undefined */
  items?: string[];
  source?: 'env' | 'config';
  configPath: string;
  configError?: string;
}

/**
 * 環境変数（`separator` で区切る）→ 設定ファイルのキーの順に、文字列の一覧を読む。
 * 環境変数が空か、置き換えられていない `${VAR}` のときは設定ファイルを見る。
 */
export function readListSetting(
  envName: string,
  configKey: string,
  env: NodeJS.ProcessEnv = process.env,
  separator: string = delimiter,
): Setting {
  const raw = env[envName];
  const config = readConfigFile(env);
  if (raw !== undefined && raw.trim() !== '' && !isUnexpanded(raw)) {
    return {
      items: raw
        .split(separator)
        .map((s) => s.trim())
        .filter((s) => s !== ''),
      source: 'env',
      configPath: config.path,
    };
  }
  const items = stringList(config.values?.[configKey]);
  return {
    ...(items !== undefined ? { items, source: 'config' as const } : {}),
    configPath: config.path,
    ...(config.error !== undefined ? { configError: config.error } : {}),
  };
}

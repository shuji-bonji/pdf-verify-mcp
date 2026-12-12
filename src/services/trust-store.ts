/**
 * Trust anchor and trusted OCSP responder loading.
 *
 * 0.36.0 から、どちらもツールの引数では受け取らない。引数で渡せると、LLM が読んだ文書の
 * 指示に従って攻撃者の証明書のパスを渡したとき、攻撃者の署名が「信頼できる」と判定される。
 * サーバーを起動した人が、次のどちらかに書く（環境変数が優先）。
 *
 * - 信頼アンカー: 環境変数 `PDF_VERIFY_TRUST_ANCHORS`、または設定ファイルの `trustAnchors`
 * - 信頼する OCSP レスポンダー: 環境変数 `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS`、または
 *   設定ファイルの `trustedOcspResponders`
 *
 * 環境変数は OS のパスの区切り文字（POSIX は `:`、Windows は `;`）で複数を書ける。
 * 各項目はフォルダー（中の *.pem / *.crt / *.cer / *.der をすべて読む）かファイル。
 * PEM（CERTIFICATE ブロック 1 つ以上）と DER のどちらも読む。
 *
 * サービス層の `paths` 引数は、テストとライブラリとしての利用のために残してある
 * （ツールからは渡さない）。
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, join } from 'node:path';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { TRUST_ANCHORS_ENV, TRUSTED_OCSP_RESPONDERS_ENV } from '../constants.js';
import { logger } from '../utils/logger.js';
import { expandHome, readListSetting, type Setting } from './local-config.js';

/** 設定ファイルのキー */
export const TRUST_ANCHORS_KEY = 'trustAnchors';
export const TRUSTED_OCSP_RESPONDERS_KEY = 'trustedOcspResponders';

const CONTEXT = 'trust-store';

const CERT_EXTENSIONS = new Set(['.pem', '.crt', '.cer', '.der']);
const PEM_BLOCK = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----/g;

export interface TrustStore {
  certificates: pkijs.Certificate[];
  /** Files successfully loaded */
  sources: string[];
  /** Files that could not be parsed */
  errors: string[];
}

function parseDerCertificate(der: Uint8Array): pkijs.Certificate | null {
  try {
    const asn1 = asn1js.fromBER(
      der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength) as ArrayBuffer,
    );
    if (asn1.offset === -1) return null;
    return new pkijs.Certificate({ schema: asn1.result });
  } catch {
    return null;
  }
}

/** Parse a file that may contain PEM blocks or a single DER certificate */
function parseCertificateFile(bytes: Buffer): pkijs.Certificate[] {
  const text = bytes.toString('latin1');
  if (text.includes('-----BEGIN CERTIFICATE-----')) {
    const certs: pkijs.Certificate[] = [];
    for (const match of text.matchAll(PEM_BLOCK)) {
      const der = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
      const cert = parseDerCertificate(new Uint8Array(der));
      if (cert) certs.push(cert);
    }
    return certs;
  }
  const cert = parseDerCertificate(new Uint8Array(bytes));
  return cert ? [cert] : [];
}

/** 項目（フォルダーかファイル）を、読むファイルの一覧に広げる */
async function expandItems(
  items: string[],
  label: string,
): Promise<{ paths: string[]; errors: string[] }> {
  const paths: string[] = [];
  const errors: string[] = [];
  for (const item of items) {
    const p = expandHome(item);
    if (!isAbsolute(p)) {
      errors.push(`${item}: ${label} entries must be absolute paths`);
      continue;
    }
    try {
      const info = await stat(p);
      if (!info.isDirectory()) {
        paths.push(p);
        continue;
      }
      const entries = await readdir(p);
      paths.push(
        ...entries
          .filter((name) => CERT_EXTENSIONS.has(extname(name).toLowerCase()))
          .sort()
          .map((name) => join(p, name)),
      );
    } catch {
      logger.warn(CONTEXT, `${label} points to an unreadable path: ${item}`);
      errors.push(`${item}: unreadable path (${label})`);
    }
  }
  return { paths, errors };
}

async function loadFromSetting(
  setting: Setting,
  label: string,
  extra: string[],
): Promise<TrustStore> {
  const { paths, errors } = await expandItems(setting.items ?? [], label);
  const store = await loadCertificateFiles([...extra, ...paths]);
  store.errors.unshift(...errors);
  if (setting.configError)
    store.errors.push(`config file ${setting.configPath}: ${setting.configError}`);
  return store;
}

export function trustAnchorSetting(env: NodeJS.ProcessEnv = process.env): Setting {
  return readListSetting(TRUST_ANCHORS_ENV, TRUST_ANCHORS_KEY, env);
}

export function trustedOcspResponderSetting(env: NodeJS.ProcessEnv = process.env): Setting {
  return readListSetting(TRUSTED_OCSP_RESPONDERS_ENV, TRUSTED_OCSP_RESPONDERS_KEY, env);
}

/** Load trust anchors from the environment / config file (plus explicit paths for library use) */
export async function loadTrustAnchors(paths: string[] = []): Promise<TrustStore> {
  return loadFromSetting(trustAnchorSetting(), TRUST_ANCHORS_ENV, paths);
}

/** Load trusted OCSP responders from the environment / config file (plus explicit paths for library use) */
export async function loadTrustedOcspResponders(paths: string[] = []): Promise<TrustStore> {
  return loadFromSetting(trustedOcspResponderSetting(), TRUSTED_OCSP_RESPONDERS_ENV, paths);
}

/** 起動時に標準エラーへ書く、信頼の設定の要約 */
export async function trustSettingsStartupNote(): Promise<string> {
  const describe = (name: string, key: string, setting: Setting, store: TrustStore): string => {
    if (setting.items === undefined)
      return `${name}: not set (${name} or "${key}" in ${setting.configPath}).`;
    const where = setting.source === 'config' ? `"${key}" in ${setting.configPath}` : name;
    const errs = store.errors.length > 0 ? ` Could not load: ${store.errors.join('; ')}.` : '';
    return `${name}: ${store.certificates.length} certificate(s) from ${store.sources.length} file(s) (${where}).${errs}`;
  };
  const anchors = await loadTrustAnchors();
  const responders = await loadTrustedOcspResponders();
  return [
    describe(TRUST_ANCHORS_ENV, TRUST_ANCHORS_KEY, trustAnchorSetting(), anchors),
    describe(
      TRUSTED_OCSP_RESPONDERS_ENV,
      TRUSTED_OCSP_RESPONDERS_KEY,
      trustedOcspResponderSetting(),
      responders,
    ),
  ].join('\n');
}

/**
 * Load certificates from explicit paths only (no environment variable).
 * Used for trusted OCSP responders (v0.28.0).
 */
export async function loadCertificateFiles(allPaths: string[]): Promise<TrustStore> {
  const store: TrustStore = { certificates: [], sources: [], errors: [] };

  for (const path of allPaths) {
    try {
      const bytes = await readFile(path);
      const certs = parseCertificateFile(bytes);
      if (certs.length === 0) {
        store.errors.push(`${path}: no certificate found (expected PEM or DER)`);
        continue;
      }
      store.certificates.push(...certs);
      store.sources.push(path);
    } catch (error) {
      store.errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  logger.debug(
    CONTEXT,
    `loaded ${store.certificates.length} certificate(s) from ${store.sources.length} file(s)`,
  );
  return store;
}

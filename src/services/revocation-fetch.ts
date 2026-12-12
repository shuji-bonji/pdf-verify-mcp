/**
 * オンラインの失効確認（OCSP・CRL・caIssuers）で使う HTTP の取得（0.36.0）。
 *
 * 接続先の URL は PDF に埋め込まれた証明書に書かれているので、PDF を作った人が決められる。
 * 細工した PDF で、ループバック・社内ネットワーク・クラウドのメタデータのアドレスへ
 * GET・POST を送らせないために、次のことをする。
 *
 * - 名前解決したアドレスを、接続のたびに `destination-check.ts` で判定する（undici の
 *   `connect.lookup`）。判定したアドレスと接続するアドレスが同じになる。転送（3xx）は自分で
 *   追い、転送先も同じ検査を受ける。
 * - ホストが IP アドレスの文字列のときは名前解決が呼ばれないので、接続の前に判定する。
 * - `PDF_VERIFY_PRIVATE_HOSTS` か設定ファイルの `privateHosts` に書いたホストは検査しない。
 * - 応答の本文は `PDF_VERIFY_MAX_REVOCATION_BYTES`（既定 32 MiB）までしか読まない。
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import {
  DEFAULT_MAX_REVOCATION_BYTES,
  MAX_REVOCATION_BYTES_ENV,
  PRIVATE_HOSTS_ENV,
  REVOCATION_FETCH_TIMEOUT,
} from '../constants.js';
import { isPublicAddress, normalizeHost, resolvePrivateHosts } from './destination-check.js';

/** 追う転送の上限 */
const MAX_REDIRECTS = 5;

/** 公開でない接続先なので接続しなかった */
export class DestinationNotPublicError extends Error {
  constructor(readonly host: string) {
    super(
      `not contacted: ${host} is not a public address (list it in ${PRIVATE_HOSTS_ENV} or "privateHosts" in the config file to allow it)`,
    );
    this.name = 'DestinationNotPublicError';
  }
}

/** 応答が上限より大きいので読むのをやめた */
export class ResponseTooLargeError extends Error {
  constructor(readonly limit: number) {
    super(`response larger than ${limit} bytes (${MAX_REVOCATION_BYTES_ENV})`);
    this.name = 'ResponseTooLargeError';
  }
}

export function maxRevocationBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number.parseInt(env[MAX_REVOCATION_BYTES_ENV] ?? '', 10);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_REVOCATION_BYTES;
}

type Resolver = (
  hostname: string,
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

const systemResolver: Resolver = (hostname, callback) =>
  dnsLookup(hostname, { all: true }, (error, addresses) => callback(error, addresses ?? []));

let resolver: Resolver = systemResolver;
let checkedAgent: Agent | undefined;
let uncheckedAgent: Agent | undefined;

/** テスト用: 名前解決を差し替える。引数なしで元に戻す */
export function setResolverForTesting(next?: Resolver): void {
  resolver = next ?? systemResolver;
  checkedAgent?.close().catch(() => {});
  checkedAgent = undefined;
}

/** 接続の層で断ったことを伝える印 */
class LookupRefused extends Error {
  constructor(readonly host: string) {
    super(`destination not public: ${host}`);
  }
}

function checkedLookup(
  hostname: string,
  options: { all?: boolean } | number | undefined,
  callback: (...args: unknown[]) => void,
): void {
  resolver(hostname, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
      callback(new LookupRefused(hostname));
      return;
    }
    if (typeof options === 'object' && options?.all) callback(null, addresses);
    else callback(null, addresses[0]?.address, addresses[0]?.family);
  });
}

function dispatcherFor(privateHostAllowed: boolean): Agent {
  if (privateHostAllowed) {
    uncheckedAgent ??= new Agent();
    return uncheckedAgent;
  }
  checkedAgent ??= new Agent({ connect: { lookup: checkedLookup as never } });
  return checkedAgent;
}

function findLookupRefused(error: unknown): LookupRefused | undefined {
  let current: unknown = error;
  for (let i = 0; i < 5 && current instanceof Error; i++) {
    if (current instanceof LookupRefused) return current;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export interface RevocationResponse {
  ok: boolean;
  status: number;
  /** ok のときだけ読む */
  body: Uint8Array;
}

/** 本文を上限まで読む。超えたら読むのをやめて ResponseTooLargeError */
async function readCapped(
  response: Awaited<ReturnType<typeof undiciFetch>>,
  limit: number,
): Promise<Uint8Array> {
  const declared = Number.parseInt(response.headers.get('content-length') ?? '', 10);
  if (declared > limit) {
    await response.body?.cancel().catch(() => {});
    throw new ResponseTooLargeError(limit);
  }
  if (!response.body) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new ResponseTooLargeError(limit);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * 失効確認の接続先へ要求を送る。公開でない接続先なら DestinationNotPublicError を投げ、
 * 接続しない。http / https 以外の転送先は Error を投げる。
 */
export async function fetchRevocationData(
  url: string,
  init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: Uint8Array },
): Promise<RevocationResponse> {
  const signal = AbortSignal.timeout(REVOCATION_FETCH_TIMEOUT);
  const privateHosts = resolvePrivateHosts().hosts;
  const limit = maxRevocationBytes();
  let current = new URL(url);

  for (let hop = 0; ; hop++) {
    if (hop > MAX_REDIRECTS) throw new Error('too many redirects');
    if (!['http:', 'https:'].includes(current.protocol)) {
      throw new Error(`unsupported protocol: ${current.protocol}`);
    }
    const host = normalizeHost(current.hostname);
    const allowed = privateHosts.has(host);
    if (!allowed && isIP(host) !== 0 && !isPublicAddress(host)) {
      throw new DestinationNotPublicError(host);
    }
    let response: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      response = await undiciFetch(current, {
        method: init.method,
        headers: init.headers,
        body: init.body,
        redirect: 'manual',
        signal,
        dispatcher: dispatcherFor(allowed),
      });
    } catch (error) {
      if (findLookupRefused(error)) throw new DestinationNotPublicError(host);
      throw error;
    }
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      current = new URL(location, current);
      // 303 と、POST への 301/302 は GET に変える（fetch の既定と同じ）
      if (
        response.status === 303 ||
        (init.method === 'POST' && response.status !== 307 && response.status !== 308)
      ) {
        init = { method: 'GET', headers: undefined, body: undefined };
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { ok: false, status: response.status, body: new Uint8Array(0) };
    }
    return { ok: true, status: response.status, body: await readCapped(response, limit) };
  }
}

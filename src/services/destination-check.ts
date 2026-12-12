/**
 * オンラインの失効確認（OCSP・CRL・caIssuers）の接続先の検査（0.36.0）。
 *
 * pdf-reader-mcp 0.34.0 の `src/services/destination-check.ts`（`read_url` の接続先の検査）を
 * 写したもの。判定の一覧と出典は reader の
 * `openspec/changes/archive/*-read-url-destination-check/design.md` の 1・1.1 にある。
 * 2 つのリポジトリで一覧を変えるときは、両方を同じに直すこと。
 *
 * 公開でないアドレス（IANA の IPv4 / IPv6 Special-Purpose Address Registry で
 * `Globally Reachable` が False のブロックと、マルチキャスト）には接続しない。
 * 接続先の URL は PDF に埋め込まれた証明書（AIA・CRLDistributionPoints）に書かれており、
 * PDF を作った人が自由に決められるため。
 *
 * 例外として、起動した人が `PDF_VERIFY_PRIVATE_HOSTS`（環境変数）か、設定ファイルの
 * `privateHosts`（pdf-reader-mcp と共有）に書いたホストには接続する。
 */

import { BlockList, isIP } from 'node:net';
import { PRIVATE_HOSTS_ENV } from '../constants.js';
import { readListSetting } from './local-config.js';

/** 設定ファイルのキー（pdf-reader-mcp と共有） */
export const PRIVATE_HOSTS_KEY = 'privateHosts';

/** IPv4 の公開でないブロック（design.md 1・1.1） */
const IPV4_BLOCKS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.2', 32],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

/** IPv6 の公開でないブロック（design.md 1・1.1）。IPv4 を埋め込むものは別に判定する */
const IPV6_BLOCKS: ReadonlyArray<readonly [string, number]> = [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['100:0:0:1::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['3fff::', 20],
  ['5f00::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
];

/** `2001::/23` の中で `Globally Reachable` が True のもの（除く） */
const IPV6_GLOBAL_EXCEPTIONS: ReadonlyArray<readonly [string, number]> = [
  ['2001:1::1', 128],
  ['2001:1::2', 128],
  ['2001:1::3', 128],
  ['2001:3::', 32],
  ['2001:4:112::', 48],
  ['2001:20::', 28],
  ['2001:30::', 28],
];

const blocked = new BlockList();
for (const [a, p] of IPV4_BLOCKS) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of IPV6_BLOCKS) blocked.addSubnet(a, p, 'ipv6');

const exceptions = new BlockList();
for (const [a, p] of IPV6_GLOBAL_EXCEPTIONS) exceptions.addSubnet(a, p, 'ipv6');

/** IPv6 のアドレスを 8 つの 16 ビットに展開する（`::` と末尾の IPv4 表記を含む） */
function ipv6Groups(address: string): number[] | undefined {
  let addr = address.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (v4?.[1]) {
    const o = v4[1].split('.').map(Number);
    addr = `${addr.slice(0, -v4[1].length)}${(((o[0] ?? 0) << 8) | (o[1] ?? 0)).toString(16)}:${(((o[2] ?? 0) << 8) | (o[3] ?? 0)).toString(16)}`;
  }
  const [head, tail] = addr.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : undefined;
  const groups =
    t === undefined ? h : [...h, ...new Array(8 - h.length - t.length).fill('0'), ...t];
  if (groups.length !== 8) return undefined;
  return groups.map((g) => Number.parseInt(g, 16));
}

function v4FromGroups(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/**
 * IPv6 のアドレスに IPv4 が埋め込まれていれば、その IPv4 を返す。
 * `::ffff:0:0/96`（IPv4-mapped）・`64:ff9b::/96`（NAT64）・`2002::/16`（6to4）。
 */
function embeddedIpv4(address: string): string | undefined {
  const g = ipv6Groups(address);
  if (!g) return undefined;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff)
    return v4FromGroups(g6, g7);
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return v4FromGroups(g6, g7);
  if (g0 === 0x2002) return v4FromGroups(g1, g2);
  return undefined;
}

/**
 * アドレスが公開のものか（SPEC-READER-READ-URL-001）。
 * IP アドレスとして読めない文字列は、公開でないものとして扱う（断る側に倒す）。
 */
export function isPublicAddress(address: string): boolean {
  const addr = address.replace(/^\[|\]$/g, '');
  const family = isIP(addr);
  if (family === 4) return !blocked.check(addr, 'ipv4');
  if (family !== 6) return false;
  const v4 = embeddedIpv4(addr);
  if (v4 !== undefined) return isPublicAddress(v4);
  if (exceptions.check(addr, 'ipv6')) return true;
  return !blocked.check(addr, 'ipv6');
}

/** ホストの比べ方をそろえる（小文字・角括弧を外す・末尾の点を取る） */
export function normalizeHost(host: string): string {
  let h = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  while (h.endsWith('.')) h = h.slice(0, -1);
  if (isIP(h) === 0) {
    // `new URL` と同じ正規化（10 進・16 進の IPv4 など）にかける
    try {
      const parsed = new URL(`http://${h}/`).hostname;
      h = parsed.replace(/^\[|\]$/g, '').replace(/\.$/, '');
    } catch {
      // URL として読めない項目は、そのまま比べる（一致しないだけ）
    }
  } else if (isIP(h) === 6) {
    try {
      h = new URL(`http://[${h}]/`).hostname.replace(/^\[|\]$/g, '');
    } catch {
      // そのまま
    }
  }
  return h;
}

export interface PrivateHosts {
  hosts: Set<string>;
  /** どこから読んだか（無ければ undefined） */
  source?: 'env' | 'config';
}

/**
 * 接続を許すホスト。環境変数 → 設定ファイルの `privateHosts` の順に読む。
 * 呼び出しのたびに読む。
 */
export function resolvePrivateHosts(env: NodeJS.ProcessEnv = process.env): PrivateHosts {
  const setting = readListSetting(PRIVATE_HOSTS_ENV, PRIVATE_HOSTS_KEY, env, ',');
  if (setting.items === undefined || setting.items.length === 0) return { hosts: new Set() };
  return { hosts: toSet(setting.items), source: setting.source };
}

function toSet(items: string[]): Set<string> {
  return new Set(items.map((s) => normalizeHost(s)).filter((s) => s !== ''));
}

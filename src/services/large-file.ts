/**
 * 基準を超えるファイルを、1 回の呼び出しに限り承諾して処理する（SPEC-VERIFY-COMMON-ERRORS-008・009。
 * pdf-agent-stack#74）。
 *
 * 承諾（引数 `allowLargeFile`）と、承諾のうえで処理したファイルの大きさは、ツールの呼び出しごとの
 * 入れ物に置く。`tools/index.ts` が呼び出しを入れ物で包んで応答に `largeFile` を書き、大きさを
 * 比べる側（`utils/error-handler.ts` の `checkFileSize`）が読み書きする。
 * 🔴 承諾はサーバーに覚えさせない。入れ物は呼び出しが終われば捨てる。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** 基準を超えるファイルを、引数の承諾で処理したこと（応答の最上位の `largeFile`） */
export interface LargeFileConsent {
  sizeBytes: number;
  limitBytes: number;
  ceilingBytes: number;
  consent: 'argument';
}

export interface LargeFileScope {
  allowLargeFile: boolean;
  largeFile?: LargeFileConsent;
}

const scopes = new AsyncLocalStorage<LargeFileScope>();

/** `run` の間、引数の承諾を見られるようにする。 */
export async function withLargeFileScope<T>(
  allowLargeFile: boolean,
  run: () => Promise<T>,
): Promise<{ result: T; largeFile: LargeFileConsent | undefined }> {
  const scope: LargeFileScope = { allowLargeFile };
  return scopes.run(scope, async () => ({ result: await run(), largeFile: scope.largeFile }));
}

/** いまの呼び出しの入れ物。呼び出しの外では `undefined`。読み口は作ったときの入れ物を持つ */
export function currentLargeFileScope(): LargeFileScope | undefined {
  return scopes.getStore();
}

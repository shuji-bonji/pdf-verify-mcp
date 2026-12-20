/**
 * Tool registration.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { type LargeFileConsent, withLargeFileScope } from '../services/large-file.js';
import { resolveReadPath } from '../services/locations.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { registerDetectPadesLevel } from './detect-pades-level.js';
import { registerEvaluatePolicy } from './evaluate-policy.js';
import { registerIdentifyConformance } from './identify-conformance.js';
import { rejectingLegacyNames } from './legacy-arguments.js';
import { registerValidateClauses } from './validate-clauses.js';
import { registerValidateConformance } from './validate-conformance.js';
import { registerVerifyIntegrity } from './verify-integrity.js';
import { registerVerifySignatures } from './verify-signatures.js';

/**
 * ツールの入口で `filePath` を読んでよい場所の中の絶対パスに直す（0.36.0）。
 *
 * 相対パスは `PDF_INPUT_DIRS`・`PDF_OUTPUT_DIR` を基準に解決し、絶対パスは場所の中に
 * あるかを確かめる。外なら、ツールの処理に入らずに誤りを返す。7 ツールすべてが
 * ここを通るよう、registerTool を包む。
 */
function withLocations(server: McpServer): McpServer {
  const register = server.registerTool.bind(server);
  // biome-ignore lint/suspicious/noExplicitAny: registerTool の多重定義をまとめて包む
  (server as any).registerTool = (name: string, config: unknown, handler: any) =>
    // biome-ignore lint/suspicious/noExplicitAny: 同上
    (register as any)(name, config, async (args: Record<string, unknown>, extra: unknown) => {
      if (typeof args?.filePath === 'string') {
        try {
          args = { ...args, filePath: resolveReadPath('filePath', args.filePath) };
        } catch (error) {
          const body = handleStructuredError(error);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(body, null, 2) }],
            isError: true,
          };
        }
      }
      const { result, largeFile } = await withLargeFileScope(
        args?.allowLargeFile === true,
        async () => handler(args, extra),
      );
      return withLargeFileNote(result, largeFile);
    });
  return server;
}

/**
 * 基準を超えるファイルを承諾のうえで処理した応答に、そのことを書く（SPEC-VERIFY-COMMON-ERRORS-008）。
 * JSON の本文は最上位（`file_path` の次）に `largeFile` を置き、markdown の本文は先頭に 1 行を
 * 足す。エラーの応答と、基準以下で処理した応答には何も足さない。
 */
export function withLargeFileNote(
  result: unknown,
  largeFile: LargeFileConsent | undefined,
): unknown {
  if (!largeFile || typeof result !== 'object' || result === null) return result;
  const r = result as { isError?: boolean; content?: Array<{ type: string; text?: string }> };
  if (r.isError === true || !Array.isArray(r.content)) return result;
  const first = r.content[0];
  if (first?.type !== 'text' || typeof first.text !== 'string') return result;
  let text: string;
  const parsed = parseObject(first.text);
  if (parsed) {
    const { file_path, ...rest } = parsed;
    text = JSON.stringify(
      file_path === undefined ? { largeFile, ...rest } : { file_path, largeFile, ...rest },
      null,
      2,
    );
  } else {
    const bytes = (n: number) => `${n.toLocaleString('en-US')} bytes`;
    text =
      `allowLargeFile: this file is ${bytes(largeFile.sizeBytes)}, over the size limit of ` +
      `${bytes(largeFile.limitBytes)}, and was checked in this call only with the caller's ` +
      `consent (ceiling ${bytes(largeFile.ceilingBytes)}).\n\n${first.text}`;
  }
  return { ...r, content: [{ ...first, text }, ...r.content.slice(1)] };
}

/** JSON の本文なら、その最上位のオブジェクト。markdown の本文なら `undefined`。 */
function parseObject(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith('{')) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function registerAllTools(target: McpServer): void {
  // 旧名を断る層（0.40.0）がパスの解決より先に動く
  const server = withLocations(rejectingLegacyNames(target));
  registerVerifySignatures(server);
  registerVerifyIntegrity(server);
  registerDetectPadesLevel(server);
  registerIdentifyConformance(server);
  registerValidateConformance(server);
  registerValidateClauses(server);
  registerEvaluatePolicy(server);
}

/**
 * Tool registration.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { resolveReadPath } from '../services/locations.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { registerDetectPadesLevel } from './detect-pades-level.js';
import { registerEvaluatePolicy } from './evaluate-policy.js';
import { registerIdentifyConformance } from './identify-conformance.js';
import { acceptingLegacyNames } from './legacy-arguments.js';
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
      return handler(args, extra);
    });
  return server;
}

export function registerAllTools(target: McpServer): void {
  // 旧名の受け付け（0.38.0）がパスの解決より先に動く
  const server = withLocations(acceptingLegacyNames(target));
  registerVerifySignatures(server);
  registerVerifyIntegrity(server);
  registerDetectPadesLevel(server);
  registerIdentifyConformance(server);
  registerValidateConformance(server);
  registerValidateClauses(server);
  registerEvaluatePolicy(server);
}

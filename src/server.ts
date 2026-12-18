/**
 * MCP サーバの組み立て（family 規約 specs/06 §2.1: McpServer + registerTool + zod）。
 *
 * index.ts から切り離してある理由は、トランスポートを立てずにサーバを組めるようにするため。
 * `tests/unit/registry.test.ts` が InMemoryTransport 越しにここを駆動して、
 * 外部に出るツールの仕様（名前・引数・必須キー・additionalProperties）を固定する。
 * index.ts は stdio に繋ぐ入口だけを持つ。
 */
import { McpServer } from '@modelcontextprotocol/server';
import { PACKAGE_INFO, SERVER_NAME } from './config.js';
import { locationsNotice } from './services/locations.js';
import { registerAllTools } from './tools/index.js';

/**
 * `initialize` の応答としてクライアントへ返す説明（family 規約: PDFfamily specs/06 §2.10）。
 *
 * **本サーバは「適合を証明する」と読まれやすい。** 実際にできるのは反証だけであり、
 * さらに規範を手元に持っているかで言える強さが 3 層に分かれる（specs/09 §2）。
 * ツール説明にも書いてあるが、`instructions` はツールを 1 つも呼ばないうちに読まれる。
 * 先例は pdf-spec-mcp v0.4.5（Issue #13）/ reader v0.9.2 / writer v0.15.1。
 */
const INSTRUCTIONS = `${SERVER_NAME} v${PACKAGE_INFO.version}. Compare with \`npm view ${PACKAGE_INFO.name} version\` when freshness matters.

This server DISPROVES. It cannot prove that a document conforms or that a signature is trustworthy. Read every result as "what could be shown to be wrong, was looked for", not as a certificate.

Rules for stating results:
  - PDF/A (ISO 19005) is NOT in this family's corpus; veraPDF decides. Say "veraPDF judged this COMPLIANT", never "conforms to ISO 19005".
  - PAdES (ETSI EN 319 142): detect_pades_level OBSERVES structure. Never write "conforms to PAdES B-LT".
  - Not performed: authoritativeValidation.performed = false means veraPDF did not run. A native subset result is a weaker claim, not a pass; report the non-execution.
  - Trust: "valid" without trust anchors means the cryptography checks out, NOT that the signer is who they claim (trust: not_evaluated). Trust anchors are set by the user at server start (PDF_VERIFY_TRUST_ANCHORS or the config file), never by a tool argument.
  - Revocation: if it could not be checked, do not claim "not revoked".
  - null means "could not be read or looked for", never "none".
  - evaluate_policy: the verdict comes from a deterministic rule engine. Advisories never change it; an advisory is not a failure and its absence is not a pass.
  - Errors: branch on code, not on the error text.
  - Nothing here judges whether the content is true.

ISO 32000 and ISO 14289 (PDF/UA) clauses can be quoted, so state those plainly. validate_clauses checks constraints mapped from ISO 32000 clauses, the ground veraPDF does not cover: no failures means "nothing could be disproved", never "conforms"; needs_external_fact is not a pass; a failure marked as a trace addresses the PDF processor, not necessarily the last writer; report a failure's Context line with it.

For what a specification requires, ask pdf-spec-mcp. For what is inside a file, ask pdf-reader-mcp.`;

/**
 * 全ツールを登録した MCP サーバを組み立てて返す。
 * トランスポートは繋がない —— どう駆動するかは呼び出し側が決める。
 */
export function buildServer(): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: PACKAGE_INFO.version,
    },
    { instructions: locationsNotice() + INSTRUCTIONS },
  );

  registerAllTools(server);

  return server;
}

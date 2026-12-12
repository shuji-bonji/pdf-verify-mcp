/**
 * テスト全体の準備: 0.36.0 から、file_path を伴うツールの呼び出しには許可フォルダーの設定が要る。
 * 既存のテストが使う一時ディレクトリとリポジトリを許可する。期待値は変えない。
 * 手元の設定ファイル（~/.config/pdf-agent-stack/config.json）は読まない。
 */
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

process.env.PDF_VERIFY_ALLOWED_DIRS = [tmpdir(), resolve(import.meta.dirname, '..', '..')].join(
  delimiter,
);
process.env.PDF_AGENT_STACK_CONFIG = join(tmpdir(), 'pdf-verify-test-no-such-config.json');
delete process.env.PDF_VERIFY_PRIVATE_HOSTS;

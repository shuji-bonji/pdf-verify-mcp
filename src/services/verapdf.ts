/**
 * veraPDF CLI integration (v0.3).
 *
 * When veraPDF is installed (PDF_VERIFY_VERAPDF env var pointing at the
 * executable, or `verapdf` on PATH), PDF/A validation is delegated to it —
 * veraPDF is the authoritative implementation. Otherwise the native rule
 * subset (pdfa-validator.ts) is used.
 */

import { execFile } from 'node:child_process';
import { access, constants, stat } from 'node:fs';
import { promisify } from 'node:util';
import { VERAPDF_ENV, VERAPDF_TIMEOUT } from '../constants.js';
import { PdfVerifyError } from '../utils/error-handler.js';
import { logger } from '../utils/logger.js';
import { isXmpSchemaClause, parseVeraPdfXmpPropertyContext } from './xmp-schemas.js';

const CONTEXT = 'verapdf';
const execFileAsync = promisify(execFile);
const accessAsync = promisify(access);
const statAsync = promisify(stat);

/**
 * Well-known install locations, checked after PATH. GUI-launched MCP hosts
 * (e.g. Claude Desktop on macOS) often have a minimal PATH that excludes
 * Homebrew's bin directories.
 */
const WELL_KNOWN_PATHS = [
  '/opt/homebrew/bin/verapdf', // Homebrew (Apple Silicon)
  '/usr/local/bin/verapdf', // Homebrew (Intel) / manual install
  '/usr/bin/verapdf',
];

/** The well-known locations actually searched. Only tests replace them. */
let wellKnownPaths: readonly string[] = WELL_KNOWN_PATHS;

export interface VeraPdfViolation {
  ruleId: string;
  clause: string;
  description: string;
  failedChecks: number;
  /**
   * For the XMP extension-schema rules (ISO 19005-1 6.7.8 / -2,-3,-4 6.6.2.3.x): the
   * properties veraPDF named in its check contexts, as `namespace` + `prefix:name` (#23).
   * veraPDF's own message says only "not predefined, or not defined in any extension
   * schema"; which namespace that was is in the context, and this carries it forward.
   */
  xmpProperties?: { namespace: string; property: string }[];
}

export interface VeraPdfReport {
  compliant: boolean;
  flavour: string;
  passedRules: number;
  failedRules: number;
  violations: VeraPdfViolation[];
}

/**
 * Where the executable came from. Recorded because "which veraPDF ran" is part
 * of the provenance of a verdict: the same env var pointing at a different
 * build produces a different rule count.
 */
export type VeraPdfSource = 'env' | 'path' | 'well-known';

/**
 * The result of looking for veraPDF.
 *
 * `configured_path_unusable` is kept distinct from `not_installed` on purpose.
 * A stale `PDF_VERIFY_VERAPDF` is a *misconfiguration* — the operator asked for
 * a specific validator and it is not there — whereas `not_installed` is simply
 * an environment without veraPDF. Collapsing the two hides the mistake, and
 * silently falling through to another binary would be worse still: the verdict
 * would then come from a validator nobody chose.
 */
export type VeraPdfAvailability =
  | { available: true; path: string; source: VeraPdfSource }
  | { available: false; reason: 'not_installed' }
  | {
      available: false;
      reason: 'configured_path_unusable';
      configuredPath: string;
      detail: string;
    };

/**
 * The size and modification time of a found executable. A remembered lookup or
 * version is only reused while the file still has the same fingerprint.
 */
interface ExecutableFingerprint {
  size: number;
  mtimeMs: number;
}

async function fingerprintOf(path: string): Promise<ExecutableFingerprint | null> {
  try {
    const s = await statAsync(path);
    return { size: s.size, mtimeMs: s.mtimeMs };
  } catch {
    return null;
  }
}

function sameFingerprint(a: ExecutableFingerprint, b: ExecutableFingerprint | null): boolean {
  return b !== null && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/**
 * The last successful lookup, with the env value it answered and the executable's
 * fingerprint (#24). Only a lookup that **found** veraPDF is remembered.
 *
 * MCP hosts keep one server process for the whole conversation. Remembering
 * `not_installed` for the life of the process meant that installing veraPDF (or
 * putting it on PATH) after the first call changed nothing until a restart, and
 * the report kept saying "no executable is on PATH" — a statement about the
 * PATH at the first call, presented as one about now. A miss costs one `which`
 * and a few `access` calls, so it is simply looked up again.
 */
let cachedAvailability:
  | {
      availability: VeraPdfAvailability & { available: true };
      env: string | undefined;
      fingerprint: ExecutableFingerprint;
    }
  | undefined;

/**
 * Locate the veraPDF executable (env var first, then PATH, then well-known
 * locations) and report *why* when it cannot be used.
 *
 * The env var is checked for executability like every other candidate. It used
 * to be trusted blindly, so a stale path was accepted as found and only failed
 * later inside execFile — surfacing as "veraPDF execution failed" instead of
 * "the validator you configured is not there". That is the failure mode this
 * function exists to prevent.
 *
 * A found executable is reused while the env value is the same and the file
 * keeps its size and modification time (one `stat` per call). Anything else —
 * a miss, a changed file, a removed file — is looked up again.
 */
export async function resolveVeraPdf(): Promise<VeraPdfAvailability> {
  const envPath = process.env[VERAPDF_ENV];
  if (cachedAvailability !== undefined && cachedAvailability.env === envPath) {
    const current = await fingerprintOf(cachedAvailability.availability.path);
    if (sameFingerprint(cachedAvailability.fingerprint, current)) {
      return cachedAvailability.availability;
    }
  }
  cachedAvailability = undefined;

  const result = await lookUpVeraPdf(envPath);
  if (result.available) {
    const fingerprint = await fingerprintOf(result.path);
    if (fingerprint !== null)
      cachedAvailability = { availability: result, env: envPath, fingerprint };
  }
  return result;
}

async function lookUpVeraPdf(envPath: string | undefined): Promise<VeraPdfAvailability> {
  if (envPath) {
    try {
      await accessAsync(envPath, constants.X_OK);
      return { available: true, path: envPath, source: 'env' };
    } catch (error) {
      // Deliberately NOT falling through to PATH: an explicit setting that is
      // wrong must surface, not be papered over by a different executable.
      logger.debug(CONTEXT, `${VERAPDF_ENV}=${envPath} is not executable`);
      return {
        available: false,
        reason: 'configured_path_unusable',
        configuredPath: envPath,
        detail:
          (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'no such file' : 'not executable',
      };
    }
  }

  try {
    const which = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(which, ['verapdf'], { timeout: 5000 });
    const found = stdout.split('\n')[0]?.trim();
    if (found) return { available: true, path: found, source: 'path' };
  } catch {
    // fall through to well-known locations
  }

  for (const candidate of wellKnownPaths) {
    try {
      await accessAsync(candidate, constants.X_OK);
      logger.debug(CONTEXT, `veraPDF found at well-known path: ${candidate}`);
      return { available: true, path: candidate, source: 'well-known' };
    } catch {
      // try next
    }
  }

  return { available: false, reason: 'not_installed' };
}

/** Locate the veraPDF executable, or null when it cannot be used. */
export async function findVeraPdf(): Promise<string | null> {
  const availability = await resolveVeraPdf();
  return availability.available ? availability.path : null;
}

/**
 * Pull the version out of `verapdf --version` output.
 *
 * 🔴 **Not the first line.** The JVM writes warnings before it (measured with
 * veraPDF 1.30.0 on Homebrew, 2026-08-18):
 *
 * ```
 * WARNING: Final field flavour in class org.verapdf... has been mutated reflectively
 * WARNING: Use --enable-final-field-mutation=ALL-UNNAMED to avoid a warning
 * WARNING: Mutating final fields will be blocked in a future release...
 * veraPDF 1.30.0
 * Built: Wed Jun 03 13:47:00 JST 2026
 * ```
 *
 * Returns null when no such line is there — an unrecognised build is recorded
 * as "unknown", never guessed.
 */
export function parseVeraPdfVersion(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*veraPDF\s+(\S+)\s*$/.exec(line);
    if (match?.[1]) return match[1];
  }
  return null;
}

const cachedVersions = new Map<
  string,
  { version: string | null; fingerprint: ExecutableFingerprint }
>();

/**
 * The version of a resolved veraPDF executable, or null when it cannot be read.
 *
 * **Why this is asked for at all.** The file header says which veraPDF ran is
 * part of the provenance of a verdict, and the path alone does not answer it:
 * on the machine this was measured, Homebrew's directory says `1.30.2` while
 * veraPDF answers `1.30.0`. A rule count is only comparable across runs of the
 * *same* build, so the number that decided a verdict has to travel with it.
 *
 * Cached per executable **and its fingerprint** (#24): one extra process per
 * build, not per file. Upgrading veraPDF keeps the path (Homebrew's
 * `/opt/homebrew/bin/verapdf`) but changes the file it resolves to, and the
 * version is read again — otherwise the report would carry the old build as the
 * provenance of a verdict the new build made. An unreadable version (`null`) is
 * kept for the same file too: the same build answers the same way.
 */
export async function veraPdfVersion(executable: string): Promise<string | null> {
  const fingerprint = await fingerprintOf(executable);
  const cached = cachedVersions.get(executable);
  if (cached !== undefined && sameFingerprint(cached.fingerprint, fingerprint)) {
    return cached.version;
  }

  let version: string | null = null;
  try {
    const { stdout, stderr } = await execFileAsync(executable, ['--version'], { timeout: 15000 });
    // The warnings may land on either stream depending on the JVM; read both.
    version = parseVeraPdfVersion(stdout) ?? parseVeraPdfVersion(stderr);
  } catch (error) {
    // A validator that cannot say its version still validates. Record "unknown"
    // rather than refusing the verdict.
    logger.debug(CONTEXT, `could not read the veraPDF version: ${String(error)}`);
  }
  if (fingerprint !== null) cachedVersions.set(executable, { version, fingerprint });
  else cachedVersions.delete(executable);
  return version;
}

/** Reset the cached lookup (for tests) */
export function resetVeraPdfCache(): void {
  cachedAvailability = undefined;
  cachedVersions.clear();
}

/**
 * Replace the well-known locations (for tests only; `null` restores the defaults).
 *
 * Without this a machine with veraPDF in /opt/homebrew/bin cannot reproduce
 * "not installed anywhere", so a test of that path could only skip there
 * (SPEC-VERIFY-VALIDATE-CONFORMANCE-013). Not exported from the package entry.
 */
export function setWellKnownPathsForTesting(paths: readonly string[] | null): void {
  wellKnownPaths = paths ?? WELL_KNOWN_PATHS;
  resetVeraPdfCache();
}

interface VeraPdfJsonRuleSummary {
  ruleStatus?: string;
  specification?: string;
  clause?: string;
  testNumber?: number;
  description?: string;
  failedChecks?: number;
  checks?: { status?: string; context?: string; errorMessage?: string }[];
}

interface VeraPdfJson {
  report?: {
    jobs?: {
      validationResult?: {
        compliant?: boolean;
        profileName?: string;
        details?: {
          passedRules?: number;
          failedRules?: number;
          ruleSummaries?: VeraPdfJsonRuleSummary[];
        };
      }[];
    }[];
  };
}

/**
 * Run veraPDF against a file.
 *
 * @param flavour veraPDF flavour id (e.g. '1b', '2b', '3b') or undefined for auto
 */
export async function runVeraPdf(
  executable: string,
  filePath: string,
  flavour?: string,
): Promise<VeraPdfReport> {
  const args = ['--format', 'json'];
  if (flavour) {
    args.push('--flavour', flavour);
  }
  args.push(filePath);

  let stdout: string;
  try {
    const result = await execFileAsync(executable, args, {
      timeout: VERAPDF_TIMEOUT,
      maxBuffer: 64 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (error) {
    // veraPDF exits non-zero for non-compliant files but still writes the report
    const execError = error as { stdout?: string; message?: string };
    if (execError.stdout) {
      stdout = execError.stdout;
    } else {
      throw new Error(`veraPDF execution failed: ${execError.message ?? String(error)}`);
    }
  }

  return parseVeraPdfReport(stdout, flavour);
}

/**
 * Turn veraPDF's JSON report into a `VeraPdfReport`. Separate from running the binary so
 * the parsing can be tested against saved reports in CI, where veraPDF is not installed.
 */
/** `6.2` before `6.10`: dot-separated parts compare as numbers; a non-numeric part compares as text. */
function compareClauses(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

function compareRuleSummaries(
  a: { specification?: string; clause?: string; testNumber?: number },
  b: { specification?: string; clause?: string; testNumber?: number },
): number {
  const sa = a.specification ?? '';
  const sb = b.specification ?? '';
  if (sa !== sb) return sa < sb ? -1 : 1;
  const byClause = compareClauses(a.clause ?? '', b.clause ?? '');
  if (byClause !== 0) return byClause;
  return (a.testNumber ?? 0) - (b.testNumber ?? 0);
}

export function parseVeraPdfReport(stdout: string, flavour?: string): VeraPdfReport {
  let json: VeraPdfJson;
  try {
    json = JSON.parse(stdout) as VeraPdfJson;
  } catch {
    throw new Error(
      'veraPDF output is not valid JSON (check the veraPDF version supports --format json)',
    );
  }

  const validation = json.report?.jobs?.[0]?.validationResult?.[0];
  if (!validation) {
    throw new PdfVerifyError(
      'veraPDF report contains no validation result',
      'VERAPDF_NO_RESULT',
      'The validator ran but returned no validationResult. If the file is encrypted, expect ENCRYPTED_PDF from validate_conformance instead. Do not treat this as INTERNAL_ERROR or as a pass.',
    );
  }

  // SPEC-VERIFY-VALIDATE-CONFORMANCE-020 (#98): the same set of rules comes back in the same
  // order whatever order veraPDF wrote them in — specification, clause (numerically), test number.
  const summaries = [...(validation.details?.ruleSummaries ?? [])].sort(compareRuleSummaries);
  const violations: VeraPdfViolation[] = summaries
    .filter((s) => s.ruleStatus !== 'PASSED')
    .map((s) => {
      const v: VeraPdfViolation = {
        ruleId: `${s.specification ?? ''} ${s.clause ?? ''}-${s.testNumber ?? ''}`.trim(),
        clause: s.clause ?? 'unknown',
        description: s.description ?? '',
        failedChecks: s.failedChecks ?? 0,
      };
      if (isXmpSchemaClause(v.clause)) {
        const props = (s.checks ?? [])
          .filter((c) => c.status !== 'PASSED')
          .map((c) => parseVeraPdfXmpPropertyContext(c.context ?? ''))
          .filter((p): p is { namespace: string; property: string } => p !== null);
        if (props.length > 0) v.xmpProperties = props;
      }
      return v;
    });

  logger.debug(
    CONTEXT,
    `veraPDF: compliant=${validation.compliant}, failedRules=${validation.details?.failedRules}`,
  );

  return {
    compliant: Boolean(validation.compliant),
    flavour: validation.profileName ?? flavour ?? 'auto',
    passedRules: validation.details?.passedRules ?? 0,
    failedRules: validation.details?.failedRules ?? violations.length,
    violations,
  };
}

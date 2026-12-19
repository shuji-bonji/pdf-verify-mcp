/**
 * Specimens for verify-signatures 005〜007 (change range-read-signatures):
 * the key algorithms, signatures without signed attributes, and the
 * tampering that each requirement names.
 */
import {
  createSignedPdf,
  createTestIdentity,
  type KeyAlgorithm,
  type TestIdentity,
} from './signed-pdf.js';

export const KEY_ALGORITHMS: readonly KeyAlgorithm[] = ['rsa', 'rsa-pss', 'ecdsa-p256'];
export const SUB_FILTERS = ['ETSI.CAdES.detached', 'adbe.pkcs7.detached'] as const;

const identities = new Map<KeyAlgorithm, Promise<TestIdentity>>();

/** One identity per key algorithm, shared by a test file. */
export function identityFor(algorithm: KeyAlgorithm): Promise<TestIdentity> {
  let identity = identities.get(algorithm);
  if (!identity) {
    identity = createTestIdentity(`pdf-verify-mcp ${algorithm}`, algorithm);
    identities.set(algorithm, identity);
  }
  return identity;
}

/**
 * Change the last UTCTime in the CMS — the signingTime signed attribute,
 * which follows the certificates — leaving messageDigest as it was.
 */
export function alterSigningTime(cms: Uint8Array): Uint8Array {
  const copy = cms.slice();
  for (let i = copy.length - 15; i >= 0; i -= 1) {
    if (copy[i] === 0x17 && copy[i + 1] === 0x0d && copy[i + 14] === 0x5a) {
      // The last digit of the seconds: '0'..'9' → another digit.
      const at = i + 2 + 11;
      copy[at] = copy[at] === 0x30 ? 0x31 : 0x30;
      return copy;
    }
  }
  throw new Error('no UTCTime in the CMS');
}

/** Flip one byte inside the signed range, outside the content stream marker. */
export function tamperInsideRange(pdf: Uint8Array): Uint8Array {
  const copy = pdf.slice();
  const marker = Buffer.from('/Reason (Unit test)', 'latin1');
  const index = Buffer.from(copy).indexOf(marker);
  if (index === -1) throw new Error('marker not found');
  copy[index + '/Reason (U'.length] = 0x75; // 'n' → 'u'
  return copy;
}

export { createSignedPdf };

/**
 * CMS/PKCS#7 cryptographic verification service (pkijs + WebCrypto).
 *
 * Responsibilities:
 * - Parse the DER-encoded CMS payload from a signature's /Contents
 * - Verify the ByteRange digest against the messageDigest signed attribute
 * - Cryptographically verify the signature value with the signer certificate
 * - Summarize embedded certificates
 *
 * Trust chain evaluation against trust anchors and OCSP/CRL revocation
 * checking live in revocation.ts (wired up by verification-service.ts).
 */

import { constants, createPublicKey, createVerify, webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { DIGEST_OID_TO_HASH, NODE_HASH_NAMES, OID, WEBCRYPTO_HASHES } from '../constants.js';
import type { CertificateInfo, CmsVerificationResult, TimestampTokenResult } from '../types.js';
import { isFileChanged } from '../utils/error-handler.js';
import { logger } from '../utils/logger.js';
import { formatRdn } from '../utils/rdn.js';
import { parseCrls, parseOcspResponses } from './revocation.js';
import { contentOfBytes, digestContent, feed, type SignedContent } from './signed-content.js';

const CONTEXT = 'cms-verifier';

let engineInitialized = false;

/** Initialize the pkijs crypto engine with Node's WebCrypto (idempotent) */
export function ensureCryptoEngine(): void {
  if (engineInitialized) return;
  pkijs.setEngine(
    'node-webcrypto',
    new pkijs.CryptoEngine({
      name: 'node-webcrypto',
      crypto: webcrypto as unknown as pkijs.CryptoEngineParameters['crypto'],
    }),
  );
  engineInitialized = true;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 対象のハッシュ。同じ対象・同じアルゴリズムは 1 回だけ読む（文書タイムスタンプは
 * `messageImprint` と署名の検証で同じハッシュを使う）。
 */
const digestCache = new WeakMap<SignedContent, Map<string, Uint8Array>>();

function digestOf(hashName: string, content: SignedContent): Uint8Array {
  let byHash = digestCache.get(content);
  if (!byHash) {
    byHash = new Map();
    digestCache.set(content, byHash);
  }
  let digest = byHash.get(hashName);
  if (!digest) {
    digest = digestContent(hashName, content);
    byHash.set(hashName, digest);
  }
  return digest;
}

/** 署名属性の DER。`[0] IMPLICIT` を `SET`（0x31）に置き換えたもの（RFC 5652 §5.4）。 */
function signedAttrsDer(signerInfo: pkijs.SignerInfo): Uint8Array | null {
  if (!signerInfo.signedAttrs) return null;
  const der = new Uint8Array(signerInfo.signedAttrs.encodedValue).slice();
  der[0] = 0x31;
  return der;
}

/** 公開鍵（node:crypto の形）と署名の値 */
function nodeKeyAndSignature(
  signerInfo: pkijs.SignerInfo,
  signerCert: pkijs.Certificate,
): { key: ReturnType<typeof createPublicKey>; signature: Buffer } {
  const spkiDer = Buffer.from(signerCert.subjectPublicKeyInfo.toSchema().toBER(false));
  return {
    key: createPublicKey({ key: spkiDer, format: 'der', type: 'spki' }),
    signature: Buffer.from(new Uint8Array(signerInfo.signature.valueBlock.valueHexView)),
  };
}

const RSA_ENCRYPTION = '1.2.840.113549.1.1.1';
const RSASSA_PSS = '1.2.840.113549.1.1.10';
const EC_PUBLIC_KEY = '1.2.840.10045.2.1';
/** 署名アルゴリズムの OID → ハッシュの名前（RSA PKCS#1 v1.5・ECDSA） */
const SIGNATURE_OID_HASH: Readonly<Record<string, { hash: string; ecdsa: boolean }>> = {
  '1.2.840.113549.1.1.4': { hash: 'MD5', ecdsa: false },
  '1.2.840.113549.1.1.5': { hash: 'SHA-1', ecdsa: false },
  '1.2.840.113549.1.1.11': { hash: 'SHA-256', ecdsa: false },
  '1.2.840.113549.1.1.12': { hash: 'SHA-384', ecdsa: false },
  '1.2.840.113549.1.1.13': { hash: 'SHA-512', ecdsa: false },
  '1.2.840.10045.4.1': { hash: 'SHA-1', ecdsa: true },
  '1.2.840.10045.4.3.2': { hash: 'SHA-256', ecdsa: true },
  '1.2.840.10045.4.3.3': { hash: 'SHA-384', ecdsa: true },
  '1.2.840.10045.4.3.4': { hash: 'SHA-512', ecdsa: true },
};

/**
 * 署名を `node:crypto` の `createVerify` で検証する。対象は塊ごとに `update` へ渡す。
 * 署名属性の無い切り離された署名（対象そのものに署名している）と、WebCrypto に無い
 * ハッシュ（MD5。古い AWS の請求書など）の署名に使う。
 */
function verifyWithNodeCrypto(
  signerInfo: pkijs.SignerInfo,
  signerCert: pkijs.Certificate,
  content: SignedContent,
  digestHash: string,
): boolean {
  const { key, signature } = nodeKeyAndSignature(signerInfo, signerCert);
  const algorithm = signerInfo.signatureAlgorithm;
  const oid = algorithm.algorithmId;
  let hash = digestHash;
  let options: Parameters<ReturnType<typeof createVerify>['verify']>[0] = key;
  if (oid === RSASSA_PSS) {
    const params = new pkijs.RSASSAPSSParams({ schema: algorithm.algorithmParams });
    hash = DIGEST_OID_TO_HASH[params.hashAlgorithm.algorithmId] ?? hash;
    options = { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: params.saltLength };
  } else if (SIGNATURE_OID_HASH[oid]) {
    const known = SIGNATURE_OID_HASH[oid];
    hash = known.hash;
    if (known.ecdsa) options = { key, dsaEncoding: 'der' };
  } else if (oid === EC_PUBLIC_KEY) {
    options = { key, dsaEncoding: 'der' };
  } else if (oid !== RSA_ENCRYPTION) {
    throw new Error(`Unsupported signature algorithm: ${oid}`);
  }
  const nodeName = NODE_HASH_NAMES[hash];
  if (!nodeName) throw new Error(`Unsupported digest algorithm: ${hash}`);
  return feed(createVerify(nodeName), content).verify(options, signature);
}

/**
 * pkijs の `SignedData.verify` が署名者の証明書を探すのと同じ方法で探す
 * （発行者と製造番号、または主体鍵識別子＝公開鍵の SHA-1）。
 */
async function pkijsSignerCertificate(parsed: ParsedCms): Promise<pkijs.Certificate | null> {
  const certs = (parsed.signedData.certificates ?? []).filter(
    (c): c is pkijs.Certificate => c instanceof pkijs.Certificate,
  );
  const sid = parsed.signerInfo.sid;
  if (sid instanceof pkijs.IssuerAndSerialNumber) {
    return (
      certs.find((c) => c.issuer.isEqual(sid.issuer) && c.serialNumber.isEqual(sid.serialNumber)) ??
      null
    );
  }
  const keyId = new Uint8Array(
    sid.idBlock.isConstructed
      ? sid.valueBlock.value[0].valueBlock.valueHex
      : sid.valueBlock.valueHex,
  );
  for (const cert of certs) {
    const digest = new Uint8Array(
      await webcrypto.subtle.digest(
        'SHA-1',
        toArrayBuffer(
          new Uint8Array(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView),
        ),
      ),
    );
    if (bytesToHex(digest) === bytesToHex(keyId)) return cert;
  }
  return null;
}

/**
 * 署名者情報の署名を検証する（案 A。SPEC-VERIFY-VERIFY-SIGNATURES-006）。
 *
 * pkijs の `SignedData.verify({ checkChain: false, data })` と同じ順で同じ検査をするが、
 * 対象のバイト列全体を受け取らない。切り離された署名の対象は `content` から塊で読む。
 *
 * - 封入された内容（TSTInfo など）があればそれが対象。TSTInfo では、先に
 *   `messageImprint` を `content` のハッシュと比べる（pkijs の `tstInfo.verify({ data })`）
 * - 署名属性があれば、対象のハッシュを `messageDigest` と比べ、署名属性の DER に対する
 *   署名を pkijs の `verifyWithPublicKey`（WebCrypto）で検証する。WebCrypto に無いハッシュ
 *   （MD5）は `node:crypto`
 * - 署名属性が無ければ、対象そのものへの署名を `node:crypto` で塊ごとに検証する
 *
 * 検証できなかった理由は例外の文で返す（呼び出し側が `error` に入れる）。
 */
async function verifySignerInfo(
  parsed: ParsedCms,
  content: SignedContent | null,
): Promise<boolean> {
  const crypto = pkijs.getCrypto(true);
  const { signedData, signerInfo } = parsed;
  if (!signedData.certificates) throw new Error('No certificates attached to this signed data');
  const signerCert = await pkijsSignerCertificate(parsed);
  if (!signerCert) throw new Error('Unable to find signer certificate');

  const eContent = signedData.encapContentInfo.eContent;
  if (signedData.encapContentInfo.eContentType === OID.TST_INFO) {
    if (!eContent) throw new Error('Error during verification: TSTInfo eContent is empty');
    if (!content) throw new Error('Missed detached data input array');
    const tstInfo = pkijs.TSTInfo.fromBER(octetStringBytes(eContent));
    const imprintHash = DIGEST_OID_TO_HASH[tstInfo.messageImprint.hashAlgorithm.algorithmId];
    if (!imprintHash) {
      throw new Error(
        `Unsupported messageImprint hash: ${tstInfo.messageImprint.hashAlgorithm.algorithmId}`,
      );
    }
    const expected = new Uint8Array(tstInfo.messageImprint.hashedMessage.valueBlock.valueHexView);
    if (bytesToHex(digestOf(imprintHash, content)) !== bytesToHex(expected)) {
      throw new Error('Error during verification: TSTInfo verification is failed');
    }
  }

  const hashName = DIGEST_OID_TO_HASH[signerInfo.digestAlgorithm.algorithmId];
  if (!hashName) {
    throw new Error(`Unsupported signature algorithm: ${signerInfo.digestAlgorithm.algorithmId}`);
  }

  // 封入された内容があればそれが対象（pkijs と同じく OCTET STRING は中身、ほかは DER 全体）
  let target: SignedContent;
  if (eContent) {
    target = contentOfBytes(
      eContent.idBlock.tagClass === 1 && eContent.idBlock.tagNumber === 4
        ? octetStringBytes(eContent)
        : new Uint8Array(eContent.valueBlock.valueBeforeDecodeView),
    );
  } else {
    if (!content) throw new Error('Missed detached data input array');
    target = content;
  }

  const attrsDer = signedAttrsDer(signerInfo);
  if (!attrsDer) return verifyWithNodeCrypto(signerInfo, signerCert, target, hashName);

  if (!findAttribute(signerInfo.signedAttrs, OID.CONTENT_TYPE)) {
    throw new Error('Attribute "content-type" is a mandatory attribute for "signed attributes"');
  }
  const messageDigest = extractMessageDigest(signerInfo);
  if (!messageDigest) {
    throw new Error('Attribute "message-digest" is a mandatory attribute for "signed attributes"');
  }
  if (bytesToHex(digestOf(hashName, target)) !== bytesToHex(messageDigest)) {
    throw new Error("Error during verification: Message digest doesn't match");
  }
  if (!WEBCRYPTO_HASHES.has(hashName)) {
    return verifyWithNodeCrypto(signerInfo, signerCert, contentOfBytes(attrsDer), hashName);
  }
  return crypto.verifyWithPublicKey(
    toArrayBuffer(attrsDer),
    signerInfo.signature,
    signerCert.subjectPublicKeyInfo,
    signerInfo.signatureAlgorithm,
    signerInfo.signatureAlgorithm.algorithmId === RSA_ENCRYPTION ? hashName : undefined,
  );
}

function summarizeCertificate(cert: pkijs.Certificate): CertificateInfo {
  const subject = formatRdn(cert.subject);
  const issuer = formatRdn(cert.issuer);
  const notAfter = cert.notAfter.value;
  return {
    subject,
    issuer,
    serialNumber: bytesToHex(new Uint8Array(cert.serialNumber.valueBlock.valueHexView)),
    notBefore: cert.notBefore.value.toISOString(),
    notAfter: notAfter.toISOString(),
    isSelfSigned: subject === issuer,
    isExpiredNow: notAfter.getTime() < Date.now(),
  };
}

interface ParsedCms {
  signedData: pkijs.SignedData;
  signerInfo: pkijs.SignerInfo;
}

function parseCms(contents: Uint8Array): ParsedCms {
  const asn1 = asn1js.fromBER(toArrayBuffer(contents));
  if (asn1.offset === -1) {
    throw new Error('CMS payload is not valid BER/DER');
  }
  const contentInfo = new pkijs.ContentInfo({ schema: asn1.result });
  if (contentInfo.contentType !== OID.SIGNED_DATA) {
    throw new Error(`Unexpected CMS content type: ${contentInfo.contentType}`);
  }
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  if (signedData.signerInfos.length === 0) {
    throw new Error('CMS SignedData contains no SignerInfo');
  }
  return { signedData, signerInfo: signedData.signerInfos[0] };
}

function findAttribute(
  attrs: pkijs.SignedAndUnsignedAttributes | undefined,
  oid: string,
): pkijs.Attribute | null {
  if (!attrs) return null;
  return attrs.attributes.find((a) => a.type === oid) ?? null;
}

function extractSigningTime(signerInfo: pkijs.SignerInfo): string | null {
  const attr = findAttribute(signerInfo.signedAttrs, OID.SIGNING_TIME);
  if (!attr || attr.values.length === 0) return null;
  const value = attr.values[0] as asn1js.UTCTime | asn1js.GeneralizedTime;
  try {
    return value.toDate().toISOString();
  } catch {
    return null;
  }
}

function extractMessageDigest(signerInfo: pkijs.SignerInfo): Uint8Array | null {
  const attr = findAttribute(signerInfo.signedAttrs, OID.MESSAGE_DIGEST);
  if (!attr || attr.values.length === 0) return null;
  const octet = attr.values[0] as asn1js.OctetString;
  return new Uint8Array(octet.valueBlock.valueHexView);
}

function findSignerCertificate(parsed: ParsedCms): pkijs.Certificate | null {
  const certs = (parsed.signedData.certificates ?? []).filter(
    (c): c is pkijs.Certificate => c instanceof pkijs.Certificate,
  );
  const sid = parsed.signerInfo.sid;
  if (sid instanceof pkijs.IssuerAndSerialNumber) {
    const serial = bytesToHex(new Uint8Array(sid.serialNumber.valueBlock.valueHexView));
    const match = certs.find(
      (c) => bytesToHex(new Uint8Array(c.serialNumber.valueBlock.valueHexView)) === serial,
    );
    if (match) return match;
  }
  return certs[0] ?? null;
}

/**
 * Verify one CMS signature against the bytes covered by its ByteRange.
 *
 * @param contents  DER CMS payload (zero padding already stripped)
 * @param signed  The bytes the signature covers, read in chunks (or a Uint8Array)
 */
export async function verifyCms(
  contents: Uint8Array,
  signed: SignedContent | Uint8Array,
): Promise<CmsVerificationResult> {
  const content = signed instanceof Uint8Array ? contentOfBytes(signed) : signed;
  ensureCryptoEngine();

  const result: CmsVerificationResult = {
    signatureVerified: false,
    digestMatches: null,
    digestAlgorithm: null,
    signingTimeAttribute: null,
    hasSignatureTimestamp: false,
    signatureTimestamp: null,
    signerCertificate: null,
    embeddedCertificateCount: 0,
    error: null,
  };

  let parsed: ParsedCms;
  try {
    parsed = parseCms(contents);
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }

  const { signedData, signerInfo } = parsed;

  result.embeddedCertificateCount = (signedData.certificates ?? []).length;
  result.signingTimeAttribute = extractSigningTime(signerInfo);
  const tsAttr = findAttribute(signerInfo.unsignedAttrs, OID.SIGNATURE_TIME_STAMP);
  result.hasSignatureTimestamp = tsAttr !== null;
  if (tsAttr && tsAttr.values.length > 0) {
    try {
      const tokenDer = new Uint8Array((tsAttr.values[0] as asn1js.Sequence).toBER(false));
      // The signature timestamp's messageImprint covers the signature value.
      result.signatureTimestamp = await verifyTimestampToken(
        tokenDer,
        new Uint8Array(signerInfo.signature.valueBlock.valueHexView),
      );
    } catch (error) {
      result.signatureTimestamp = {
        imprintMatches: null,
        signatureVerified: false,
        genTime: null,
        tsaSubject: null,
        tsaTrust: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const digestOid = signerInfo.digestAlgorithm.algorithmId;
  const hashName = DIGEST_OID_TO_HASH[digestOid] ?? null;
  result.digestAlgorithm = hashName;

  const signerCert = findSignerCertificate(parsed);
  if (signerCert) {
    result.signerCertificate = summarizeCertificate(signerCert);
  }

  // 1. Independent digest comparison (ByteRange digest vs messageDigest attribute)
  if (hashName) {
    const expected = extractMessageDigest(signerInfo);
    if (expected) {
      try {
        const actual = digestOf(hashName, content);
        result.digestMatches = bytesToHex(actual) === bytesToHex(expected);
      } catch (error) {
        if (isFileChanged(error)) throw error;
        result.error = error instanceof Error ? error.message : String(error);
      }
    }
  } else {
    result.error = `Unsupported digest algorithm OID: ${digestOid}`;
  }

  // 2. Cryptographic signature verification, without handing the whole
  // content to pkijs (SPEC-VERIFY-VERIFY-SIGNATURES-006).
  try {
    result.signatureVerified = await verifySignerInfo(parsed, content);
    if (hashName !== null && !WEBCRYPTO_HASHES.has(hashName)) {
      result.error = null; // supersede the provisional "unsupported" diagnostic
      if (!result.signatureVerified) {
        result.error = `Legacy ${hashName} signature verification failed`;
      }
    }
  } catch (error) {
    if (isFileChanged(error)) throw error;
    result.signatureVerified = false;
    const message = error instanceof Error ? error.message : String(error);
    result.error = result.error ? `${result.error}; ${message}` : message;
    logger.debug(CONTEXT, `signature verification failed: ${message}`);
  }

  return result;
}

/**
 * For an RFC 3161 document timestamp: compare the TSTInfo messageImprint
 * against the digest of the signed bytes. Returns null when parsing fails.
 */
export async function verifyTimestampImprint(
  contents: Uint8Array,
  signed: SignedContent | Uint8Array,
): Promise<boolean | null> {
  const result = await verifyTimestampToken(contents, signed);
  return result.imprintMatches;
}

/**
 * Extract the raw bytes of an OCTET STRING, handling BER constructed
 * (segmented) encodings where the payload is split across inner
 * OCTET STRING chunks (pkijs produces these for encapsulated content).
 */
function octetStringBytes(octet: asn1js.OctetString): Uint8Array {
  if (!octet.idBlock.isConstructed) {
    return new Uint8Array(octet.valueBlock.valueHexView);
  }
  const chunks = (octet.valueBlock.value as asn1js.OctetString[]).map((part) =>
    octetStringBytes(part),
  );
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/**
 * Fully verify an RFC 3161 timestamp token (v0.2):
 * - TSTInfo messageImprint vs digest of the covered data
 * - TSA CMS signature over the encapsulated TSTInfo
 */
export async function verifyTimestampToken(
  tokenDer: Uint8Array,
  imprint: SignedContent | Uint8Array,
): Promise<TimestampTokenResult> {
  const imprintData = imprint instanceof Uint8Array ? contentOfBytes(imprint) : imprint;
  ensureCryptoEngine();
  const result: TimestampTokenResult = {
    imprintMatches: null,
    signatureVerified: false,
    genTime: null,
    tsaSubject: null,
    tsaTrust: null,
    error: null,
  };

  let parsed: ParsedCms;
  try {
    parsed = parseCms(tokenDer);
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }

  try {
    const eContent = parsed.signedData.encapContentInfo.eContent;
    if (!eContent) {
      result.error = 'Timestamp token has no encapsulated TSTInfo';
      return result;
    }
    const tstDer = octetStringBytes(eContent);
    const tstAsn1 = asn1js.fromBER(toArrayBuffer(tstDer));
    if (tstAsn1.offset !== -1) {
      const tstInfo = new pkijs.TSTInfo({ schema: tstAsn1.result });
      result.genTime = tstInfo.genTime.toISOString();
      const hashName = DIGEST_OID_TO_HASH[tstInfo.messageImprint.hashAlgorithm.algorithmId];
      if (hashName) {
        const actual = digestOf(hashName, imprintData);
        const expected = new Uint8Array(
          tstInfo.messageImprint.hashedMessage.valueBlock.valueHexView,
        );
        result.imprintMatches = bytesToHex(actual) === bytesToHex(expected);
      }
    }

    const tsaCert = findSignerCertificate(parsed);
    if (tsaCert) {
      result.tsaSubject = formatRdn(tsaCert.subject);
    }

    // TSA CMS signature verification over the encapsulated TSTInfo. Like pkijs,
    // the messageImprint is checked against the covered data first
    // (SPEC-VERIFY-VERIFY-SIGNATURES-007).
    result.signatureVerified = await verifySignerInfo(parsed, imprintData);
  } catch (error) {
    if (isFileChanged(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    result.error = result.error ? `${result.error}; ${message}` : message;
  }
  return result;
}

/** Artifacts extracted from a CMS payload for trust/revocation analysis */
export interface CmsArtifacts {
  signerCert: pkijs.Certificate | null;
  certificates: pkijs.Certificate[];
  /** CRLs embedded in the CMS RevocationInfoChoices */
  crls: pkijs.CertificateRevocationList[];
  /**
   * CRLs and OCSP responses from the adbe-revocationInfoArchival signed
   * attribute (ISO 32000-2 §12.8.3.3.1) — v0.27.0
   */
  archival: { crls: pkijs.CertificateRevocationList[]; ocsps: pkijs.BasicOCSPResponse[] };
  /** Signing time from the signed attribute, when present */
  signingTime: Date | null;
  /** Raw DER of the signature timestamp token in unsignedAttrs, when present */
  signatureTimestampToken: Uint8Array | null;
  /** The signature value bytes (imprint data for the signature timestamp) */
  signatureValue: Uint8Array;
}

/** Extract certificates, CRLs and timestamp material from a CMS payload */
export function extractCmsArtifacts(contents: Uint8Array): CmsArtifacts | null {
  ensureCryptoEngine();
  let parsed: ParsedCms;
  try {
    parsed = parseCms(contents);
  } catch {
    return null;
  }
  const { signedData, signerInfo } = parsed;

  const certificates = (signedData.certificates ?? []).filter(
    (c): c is pkijs.Certificate => c instanceof pkijs.Certificate,
  );
  const crls = (signedData.crls ?? []).filter(
    (c): c is pkijs.CertificateRevocationList => c instanceof pkijs.CertificateRevocationList,
  );

  const tsAttr = findAttribute(signerInfo.unsignedAttrs, OID.SIGNATURE_TIME_STAMP);
  let tokenDer: Uint8Array | null = null;
  if (tsAttr && tsAttr.values.length > 0) {
    try {
      tokenDer = new Uint8Array((tsAttr.values[0] as asn1js.Sequence).toBER(false));
    } catch {
      tokenDer = null;
    }
  }

  const signingTimeIso = extractSigningTime(signerInfo);

  return {
    signerCert: findSignerCertificate(parsed),
    certificates,
    crls,
    archival: extractRevocationInfoArchival(signerInfo),
    signingTime: signingTimeIso ? new Date(signingTimeIso) : null,
    signatureTimestampToken: tokenDer,
    signatureValue: new Uint8Array(signerInfo.signature.valueBlock.valueHexView),
  };
}

/**
 * Read the adbe-revocationInfoArchival signed attribute:
 *
 *   RevocationInfoArchival ::= SEQUENCE {
 *     crl          [0] EXPLICIT SEQUENCE OF CRLs OPTIONAL,
 *     ocsp         [1] EXPLICIT SEQUENCE OF OCSPResponse OPTIONAL,
 *     otherRevInfo [2] EXPLICIT SEQUENCE OF OtherRevInfo OPTIONAL }
 *
 * Malformed parts are skipped: an unreadable archive yields no data rather
 * than an error (the signature itself is verified elsewhere).
 */
function extractRevocationInfoArchival(signerInfo: pkijs.SignerInfo): CmsArtifacts['archival'] {
  const out: CmsArtifacts['archival'] = { crls: [], ocsps: [] };
  const attr = findAttribute(signerInfo.signedAttrs, OID.ADBE_REVOCATION_INFO_ARCHIVAL);
  const archive = attr?.values[0];
  if (!(archive instanceof asn1js.Sequence)) return out;
  for (const part of archive.valueBlock.value) {
    if (part.idBlock.tagClass !== 3) continue;
    const inner = (part as asn1js.Constructed).valueBlock.value?.[0];
    if (!(inner instanceof asn1js.Sequence)) continue;
    for (const item of inner.valueBlock.value) {
      try {
        const der = new Uint8Array(item.toBER(false));
        if (part.idBlock.tagNumber === 0) out.crls.push(...parseCrls([der]));
        else if (part.idBlock.tagNumber === 1) out.ocsps.push(...parseOcspResponses([der]));
      } catch {
        // skip unreadable entries
      }
    }
  }
  return out;
}

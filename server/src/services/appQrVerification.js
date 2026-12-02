import { createHash, createSign, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Environment, SignedDataVerifier } from '@apple/app-store-server-library'
import { GoogleAuth } from 'google-auth-library'
import { verifyAttestation } from 'node-app-attest'
import { prisma } from '../lib/prisma.js'
import { historyDigest, historyKeys, recordAccountHistory, tokenHash, validToken } from './appQrCampaign.js'

const env = process.env
const validBytes = (value, maxLength) => typeof value === 'string' && value.length > 0 && value.length <= maxLength
const nowMs = () => Date.now()
export const evidenceHash = (fields) => createHash('sha256').update(fields.join('\n')).digest()
const packagePattern = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

export function verificationAvailable(platform) {
  if (env.APP_QR_VERIFICATION_ENABLED !== 'true' || !historyDigest('configured', 'yes')) return false
  if (platform === 'android') {
    return packagePattern.test(env.APP_QR_ANDROID_PACKAGE || '') && /^[1-9]\d{5,18}$/.test(env.APP_QR_GOOGLE_PROJECT_NUMBER || '')
  }
  return platform === 'ios' && Boolean(env.APP_QR_IOS_BUNDLE && env.APP_QR_APPLE_TEAM &&
    env.APP_QR_APPLE_ROOT_CA && env.APP_QR_APPLE_APP_ID && env.APP_QR_DEVICECHECK_KEY && env.APP_QR_DEVICECHECK_KEY_ID)
}

export async function createProofChallenge(customer, platform, db = prisma) {
  if (!verificationAvailable(platform)) return null
  const nonce = randomBytes(24).toString('hex')
  const data = { hash: tokenHash(nonce), platform, expiresAt: new Date(nowMs() + 5 * 60 * 1000) }
  await db.appQrChallenge.upsert({ where: { customerId: customer.id }, create: { customerId: customer.id, ...data }, update: data })
  return { nonce, ...(platform === 'android' ? { projectNumber: env.APP_QR_GOOGLE_PROJECT_NUMBER } : {}) }
}

export function validPlayVerdict(verdict, packageName, requestHash, now = nowMs()) {
  const { requestDetails, appIntegrity, accountDetails, deviceIntegrity } = verdict || {}
  const age = now - Number(requestDetails?.timestampMillis)
  return requestDetails?.requestHash === requestHash && requestDetails.requestPackageName === packageName &&
    Number.isFinite(age) && age >= -10000 && age <= 5 * 60 * 1000 &&
    appIntegrity?.appRecognitionVerdict === 'PLAY_RECOGNIZED' && appIntegrity.packageName === packageName &&
    accountDetails?.appLicensingVerdict === 'LICENSED' &&
    deviceIntegrity?.deviceRecognitionVerdict?.includes('MEETS_DEVICE_INTEGRITY') === true
}

export function matchesPlayInstallation(visit, clickedSeconds, installedSeconds, now = nowMs()) {
  const clicked = Number(clickedSeconds) * 1000
  const installed = Number(installedSeconds) * 1000
  return Number.isSafeInteger(clicked) && Number.isSafeInteger(installed) &&
    clicked >= +visit.createdAt - 1000 && installed >= clicked && installed < +visit.expiresAt && installed <= now + 10000
}

export function matchesAppleAcquisition(visit, purchaseDate) {
  return Number.isSafeInteger(purchaseDate) && purchaseDate >= +visit.createdAt && purchaseDate < +visit.expiresAt
}

const playAuth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/playintegrity'] })
async function verifyAndroid(body) {
  if (!validBytes(body.integrityToken, 32768) || !['clickSeconds', 'installSeconds'].every(key =>
    Number.isSafeInteger(body[key]) && body[key] >= 0)) return null
  const requestHash = evidenceHash([body.nonce, body.attributionToken || '', body.clickSeconds, body.installSeconds]).toString('base64url')
  const url = `https://playintegrity.googleapis.com/v1/${env.APP_QR_ANDROID_PACKAGE}`
  const client = await playAuth.getClient()
  const { data } = await client.request({ url: url + ':decodeIntegrityToken', method: 'POST', timeout: 5000, data: { integrityToken: body.integrityToken } })
  const verdict = data?.tokenPayloadExternal
  if (!validPlayVerdict(verdict, env.APP_QR_ANDROID_PACKAGE, requestHash)) return null
  const recall = verdict.deviceIntegrity.deviceRecall?.values
  const previousDevice = recall?.bitFirst === true || recall?.bitSecond === true
  if (!previousDevice && env.APP_QR_DEVICE_RECALL_APPROVED === 'true' && recall?.bitFirst === false) {
    await client.request({ url: url + '/deviceRecall:write', method: 'POST', timeout: 5000, data: {
      integrityToken: body.integrityToken, newValues: { bitFirst: true },
    } })
  }
  return { previousDevice }
}

function deviceCheckJwt() {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: env.APP_QR_DEVICECHECK_KEY_ID })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ iss: env.APP_QR_APPLE_TEAM, iat: Math.floor(nowMs() / 1000) })).toString('base64url')
  const message = header + '.' + payload
  const signature = createSign('SHA256').update(message).sign({
    key: readFileSync(env.APP_QR_DEVICECHECK_KEY), dsaEncoding: 'ieee-p1363',
  }).toString('base64url')
  return message + '.' + signature
}

async function deviceCheck(endpoint, token, bits) {
  const host = env.APP_QR_APPLE_SANDBOX === 'true' ? 'api.development.devicecheck.apple.com' : 'api.devicecheck.apple.com'
  const result = await fetch(`https://${host}/v1/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + deviceCheckJwt(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_token: token, transaction_id: randomUUID(), timestamp: nowMs(), ...bits }),
    signal: AbortSignal.timeout(5000),
  })
  if (!result.ok) throw new Error('DeviceCheck unavailable')
  return result.text()
}

async function verifyIos(body) {
  const { attestation, keyId, appTransaction, deviceToken, deviceVerificationId } = body
  if (!validBytes(attestation, 24000) || !validBytes(keyId, 512) || !validBytes(appTransaction, 16000) ||
      !validBytes(deviceToken, 4096) || !uuidPattern.test(deviceVerificationId || '')) return null
  const challenge = [body.nonce, body.attributionToken || '', deviceVerificationId, appTransaction, deviceToken].join('\n')
  const sandbox = env.APP_QR_APPLE_SANDBOX === 'true'
  verifyAttestation({
    attestation: Buffer.from(attestation, 'base64'), challenge, keyId,
    bundleIdentifier: env.APP_QR_IOS_BUNDLE, teamIdentifier: env.APP_QR_APPLE_TEAM, allowDevelopmentEnvironment: sandbox,
  })
  const verifier = new SignedDataVerifier([readFileSync(env.APP_QR_APPLE_ROOT_CA)], true,
    sandbox ? Environment.SANDBOX : Environment.PRODUCTION, env.APP_QR_IOS_BUNDLE, Number(env.APP_QR_APPLE_APP_ID))
  const signed = await verifier.verifyAndDecodeAppTransaction(appTransaction)
  if (!signed.appTransactionId || !Number.isSafeInteger(signed.originalPurchaseDate) ||
      !uuidPattern.test(signed.deviceVerificationNonce || '') || !signed.deviceVerification) return null
  const calculated = createHash('sha384').update(signed.deviceVerificationNonce.toLowerCase() + deviceVerificationId.toLowerCase()).digest()
  const actual = Buffer.from(signed.deviceVerification, 'base64')
  if (actual.length !== calculated.length || !timingSafeEqual(actual, calculated)) return null

  const bitState = await deviceCheck('query_two_bits', deviceToken)
  const bits = bitState.trim() === 'Bit State Not Found' ? { bit0: false, bit1: false } : JSON.parse(bitState)
  if (typeof bits.bit0 !== 'boolean' || typeof bits.bit1 !== 'boolean') return null
  const previousDevice = bits.bit0 || bits.bit1
  if (!previousDevice) await deviceCheck('update_two_bits', deviceToken, { bit0: true })
  return { previousDevice, purchaseDate: signed.originalPurchaseDate }
}

export async function inspectProof(customer, body, {
  db = prisma, available = verificationAvailable, verify = { android: verifyAndroid, ios: verifyIos },
} = {}) {
  const { nonce, platform, attributionToken } = body || {}
  if (!validToken(nonce) || !available(platform) || !historyKeys(customer) ||
      (attributionToken != null && !validToken(attributionToken))) return { status: 'unavailable' }
  const where = { customerId: customer.id, hash: tokenHash(nonce), platform, expiresAt: { gt: new Date() } }
  if ((await db.appQrChallenge.deleteMany({ where })).count !== 1) return { status: 'unavailable' }
  const visit = attributionToken ? await db.appQrVisit.findUnique({ where: { tokenHash: tokenHash(attributionToken) } }) : null
  const visitValid = visit && !visit.consumedAt && +visit.expiresAt > nowMs() &&
    (visit.platform === platform || (platform === 'ios' && visit.platform === 'possible-ipad'))
  if (attributionToken && !visitValid) return { status: 'unavailable' }

  let proof
  try {
    proof = await verify[platform](body)
  } catch {
    // Provider payloads and tokens must not enter application logs.
  }
  if (!proof) {
    if (visit) await db.appQrVisit.updateMany({ where: { id: visit.id, consumedAt: null, outcome: null }, data: { outcome: 'rejected:verification' } })
    return { status: 'unavailable' }
  }

  const keys = historyKeys(customer)
  const priorAccount = await db.appQrIdentityHistory.findFirst({ where: { key: { in: Object.values(keys).filter(Boolean) } } })
  await recordAccountHistory(customer, 'verified-app', db)
  if (!visit) return { status: 'not-attributed' }

  const attributed = platform === 'android'
    ? matchesPlayInstallation(visit, body.clickSeconds, body.installSeconds)
    : matchesAppleAcquisition(visit, proof.purchaseDate)
  const verdict = proof.previousDevice || (platform === 'ios' && proof.purchaseDate < +visit.createdAt) ? 'reinstall'
    : priorAccount ? 'existing-app-user' : !attributed ? 'invalid-acquisition' : 'history-unproven'
  await db.appQrVisit.updateMany({ where: { id: visit.id, consumedAt: null }, data: {
    consumedAt: new Date(), outcome: 'rejected:' + verdict,
    ...(platform === 'ios' && attributed && !proof.previousDevice ? { verifiedAt: new Date() } : {}),
  } })
  return { status: 'ineligible' }
}

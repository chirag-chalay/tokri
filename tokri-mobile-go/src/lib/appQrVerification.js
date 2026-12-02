import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'
import { authPost, fetchJson } from './api'

export const qrVerificationPath = '/app/qr-verification'

export async function qrVerificationStatus() {
  if (!['android', 'ios'].includes(Platform.OS) || !requireOptionalNativeModule('TokriQrVerification')) return null
  return fetchJson(qrVerificationPath + '/status')
}

export async function verifyAppQr(token, code = '') {
  const native = requireOptionalNativeModule('TokriQrVerification')
  if (!native) return { status: 'unavailable' }
  const challenge = await authPost(qrVerificationPath + '/challenge', token, { platform: Platform.OS })
  if (!challenge.nonce) return { status: 'unavailable' }
  const proof = await native.proof(challenge.nonce, challenge.projectNumber || '', code)
  return authPost(qrVerificationPath + '/verify', token, proof)
}

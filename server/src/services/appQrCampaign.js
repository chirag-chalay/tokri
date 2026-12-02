import { createHash, createHmac, randomBytes } from 'node:crypto'
import { prisma } from '../lib/prisma.js'
import { phoneLookupHash } from '../monitoring/visit.js'
import { normalizePhone } from './addresses.js'

export const promotionUrl = 'https://tokriii.com/app/qr'
export const campaignId = 1
export const campaignDefaults = {
  enabled: false, percentage: 10, attributionMinutes: 1440, minimumOrder: 0,
  maximumDiscount: null, allowCouponStacking: false, startsAt: null, endsAt: null,
}
export const mandatoryRules = [
  'First-Time App Installation Only', 'Block Reinstallations', 'Block Existing App Users',
  'One Discount Per Customer', 'One Discount Per Device',
]

export const tokenHash = (token) => createHash('sha256').update(token).digest('hex')
export const validToken = (token) => typeof token === 'string' && /^[\da-f]{48}$/.test(token)

export function historyDigest(namespace, value) {
  const secret = process.env.APP_QR_HISTORY_KEY
  if (!secret || secret.length < 32 || typeof value !== 'string' || !value) return null
  return createHmac('sha256', secret).update(`${namespace}:${value}`).digest('hex')
}

export function historyKeys(customer) {
  const phone = normalizePhone(customer?.phone)
  const account = historyDigest('account', customer?.id)
  if (!account || !phone) return null
  return { customer: account, phone: historyDigest('phone', phone), historicalPhone: historyDigest('legacy-phone', phoneLookupHash(phone)) }
}

export function validateCampaign(body) {
  const percentage = body?.percentage
  const attributionMinutes = body?.attributionMinutes
  const minimumOrder = body?.minimumOrder
  const maximumDiscount = body?.maximumDiscount
  const money = (value) => typeof value === 'number' && Number.isFinite(value) &&
    value >= 0 && value <= 99999999.99 && Math.abs(value * 100 - Math.round(value * 100)) < 0.00001
  const parseDate = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) ? new Date(value) : null
  const startsAt = parseDate(body?.startsAt)
  const endsAt = parseDate(body?.endsAt)
  if (typeof body?.enabled !== 'boolean' || typeof body?.allowCouponStacking !== 'boolean' ||
      !Number.isInteger(percentage) || percentage < 1 || percentage > 100 ||
      !Number.isInteger(attributionMinutes) || attributionMinutes < 5 || attributionMinutes > 10080 ||
      !money(minimumOrder) || (maximumDiscount !== null && (!money(maximumDiscount) || maximumDiscount === 0)) ||
      (body.startsAt !== null && (!startsAt || !Number.isFinite(+startsAt))) ||
      (body.endsAt !== null && (!endsAt || !Number.isFinite(+endsAt))) ||
      (startsAt && endsAt && startsAt >= endsAt) || (body.enabled && (!startsAt || !endsAt))) {
    return { error: 'Enter valid campaign settings, including both dates to enable the discount.' }
  }
  return { settings: { enabled: body.enabled, percentage, attributionMinutes, minimumOrder,
    maximumDiscount, allowCouponStacking: body.allowCouponStacking, startsAt, endsAt } }
}

// Until both provider flows and production-signed devices pass verification, the offer stays closed.
export function campaignCanActivate() {
  return false
}

export function campaignIsActive(campaign, now = new Date(), ready = campaignCanActivate()) {
  return Boolean(ready && campaign?.enabled && campaign.historyBackfilledAt &&
    campaign.startsAt && campaign.startsAt <= now && campaign.endsAt && now < campaign.endsAt)
}

export function verificationPilotEnabled() {
  return process.env.APP_QR_VERIFICATION_PILOT === 'true' && process.env.APP_QR_VERIFICATION_ENABLED === 'true'
}

export async function getCampaign(db = prisma) {
  const row = await db.appQrCampaign.findUnique({ where: { id: campaignId } })
  return row ? { ...row, minimumOrder: Number(row.minimumOrder), maximumDiscount: row.maximumDiscount === null ? null : Number(row.maximumDiscount) }
    : { ...campaignDefaults, historyBackfilledAt: null }
}

export function saveCampaign(settings) {
  return prisma.appQrCampaign.upsert({ where: { id: campaignId }, create: { ...settings, id: campaignId }, update: settings })
}

export async function createCampaignVisit(platform, {
  db = prisma, now = new Date(), ready = campaignCanActivate(), pilotEnabled = verificationPilotEnabled(),
} = {}) {
  const campaign = await getCampaign(db)
  const active = campaignIsActive(campaign, now, ready)
  const pilot = !active && pilotEnabled && Boolean(campaign.startsAt && campaign.startsAt <= now && campaign.endsAt > now)
  const platformCanContinue = platform === 'android' || platform === 'ios' || platform === 'possible-ipad'
  const token = (active || pilot) && platformCanContinue ? randomBytes(24).toString('hex') : null
  await db.appQrVisit.create({ data: {
    platform: platform || 'unknown', createdAt: now,
    ...(token ? { tokenHash: tokenHash(token), expiresAt: new Date(Math.min(+campaign.endsAt, +now + campaign.attributionMinutes * 60000)) } : {}),
  } })
  return { campaign, active, pilot, token }
}

export function addPlayReferrer(storeUrl, token) {
  const url = new URL(storeUrl)
  url.searchParams.set('referrer', new URLSearchParams({ tokri_qr: token }).toString())
  return url.href
}

export async function recordAccountHistory(customer, source, db = prisma, firstSeenAt = new Date()) {
  const keys = historyKeys(customer)
  if (!keys) return false
  await db.appQrIdentityHistory.createMany({ data: Object.values(keys).filter(Boolean).map(key => ({ key, firstSeenAt, source })), skipDuplicates: true })
  return true
}

export async function getCampaignReport(db = prisma) {
  const [visits, verified, eligible, rejected, reinstalls, unproven, redemptions] = await Promise.all([
    db.appQrVisit.count(),
    db.appQrVisit.count({ where: { verifiedAt: { not: null } } }),
    db.appQrBenefit.count(),
    db.appQrVisit.count({ where: { outcome: { startsWith: 'rejected:' } } }),
    db.appQrVisit.count({ where: { outcome: 'rejected:reinstall' } }),
    db.appQrVisit.count({ where: { outcome: 'rejected:history-unproven' } }),
    db.$queryRaw`SELECT COUNT(*) AS redeemed, COALESCE(SUM(CASE WHEN o.status <> 'cancelled' AND o.paymentStatus <> 'refunded' THEN o.grandTotal ELSE 0 END), 0) AS revenue
      FROM AppQrBenefit b LEFT JOIN \`Order\` o ON b.orderId = o.id WHERE b.redeemedAt IS NOT NULL`,
  ])
  return { visits, verified, eligible, rejected, reinstalls, unproven,
    redeemed: Number(redemptions[0].redeemed), revenue: Number(redemptions[0].revenue) }
}

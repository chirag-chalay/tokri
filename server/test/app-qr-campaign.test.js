import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { Resvg } from '@resvg/resvg-js'
import { buildAppQrCampaignRouter } from '../src/routes/appQrCampaign.js'
import {
  addPlayReferrer, campaignCanActivate, campaignDefaults, campaignIsActive, createCampaignVisit, tokenHash, validateCampaign,
} from '../src/services/appQrCampaign.js'
import { evidenceHash, matchesAppleAcquisition, matchesPlayInstallation, validPlayVerdict } from '../src/services/appQrVerification.js'
import { posterSvg, promotionQrSvg } from '../src/services/appQrPoster.js'

const start = new Date('2026-11-27T09:00:00.000Z')
const end = new Date('2026-11-27T10:00:00.000Z')
const now = new Date('2026-11-27T09:55:00.000Z')
const configured = { ...campaignDefaults, enabled: true, startsAt: start, endsAt: end, historyBackfilledAt: start }

test('campaign settings validate percentage, dates, monetary values and activation readiness', () => {
  assert.equal(validateCampaign(campaignDefaults).settings.percentage, 10)
  assert.ok(validateCampaign({ ...campaignDefaults, percentage: 101 }).error)
  assert.ok(validateCampaign({ ...campaignDefaults, attributionMinutes: 1 }).error)
  assert.ok(validateCampaign({ ...campaignDefaults, maximumDiscount: 0 }).error)
  assert.ok(validateCampaign({ ...campaignDefaults, minimumOrder: 10.003 }).error)
  assert.ok(validateCampaign({ ...campaignDefaults, enabled: true }).error)
  assert.equal(campaignCanActivate(), false)
  assert.equal(campaignIsActive(configured, now), false)
  assert.equal(campaignIsActive(configured, now, true), true)
  assert.equal(campaignIsActive(configured, end, true), false)
  assert.equal(campaignIsActive({ ...configured, historyBackfilledAt: null }, now, true), false)
})

test('attribution is unpredictable, stored only as digests, expires, and is scoped to the promo route', async () => {
  const rows = []
  const db = {
    appQrCampaign: { findUnique: async () => configured },
    appQrVisit: { create: async ({ data }) => rows.push(data) },
  }
  const disabled = await createCampaignVisit('android', { db, now })
  assert.equal(disabled.token, null)
  const pilot = await createCampaignVisit('ios', { db, now, pilotEnabled: true })
  assert.equal(pilot.active, false)
  assert.equal(pilot.pilot, true)
  assert.match(pilot.token, /^[a-f0-9]{48}$/)
  const first = await createCampaignVisit('android', { db, now, ready: true })
  const second = await createCampaignVisit('ios', { db, now, ready: true })
  assert.match(first.token, /^[a-f0-9]{48}$/)
  assert.notEqual(first.token, second.token)
  assert.equal(rows[2].tokenHash, tokenHash(first.token))
  assert.equal(+rows[2].expiresAt, +end)
  assert.ok(!JSON.stringify(rows).includes(first.token))
  const url = new URL(addPlayReferrer('https://play.google.com/store/apps/details?id=com.example.shop&referrer=old', first.token))
  assert.equal(new URLSearchParams(url.searchParams.get('referrer')).get('tokri_qr'), first.token)
})

test('promo HTTP responses retain the general download fallback and separate mobile continuations', async (t) => {
  const app = express()
  const token = '1'.repeat(48)
  let active = false
  const googlePlayUrl = 'https://play.google.com/store/apps/details?id=com.example.shop'
  const appleAppStoreUrl = 'https://apps.apple.com/in/app/shop/id1234'
  app.use('/app/qr', buildAppQrCampaignRouter({
    readSettings: async () => ({ googlePlayUrl, appleAppStoreUrl }),
    createVisit: async () => ({ active, campaign: configured, token }),
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const request = (ua) => fetch(`http://127.0.0.1:${server.address().port}/app/qr`, {
    redirect: 'manual', headers: { 'user-agent': ua },
  })
  const disabled = await request('Android')
  assert.equal(disabled.status, 302)
  assert.equal(disabled.headers.get('location'), '/app')
  active = true
  const android = await request('Android')
  assert.equal(android.status, 302)
  assert.match(android.headers.get('location'), /referrer=tokri_qr%3D/)
  assert.match(android.headers.get('cache-control'), /no-store/)
  const iphone = await request('iPhone')
  assert.equal(iphone.headers.get('referrer-policy'), 'no-referrer')
  assert.match(await iphone.text(), new RegExp('value="' + token + '"'))
  const desktop = await request('Unknown')
  assert.doesNotMatch(await desktop.text(), new RegExp(token))
})

test('provider predicates reject stale, unlicensed, mismatched, or out-of-window evidence', () => {
  const packageName = 'com.example.shop'
  const requestHash = evidenceHash(['nonce', 'attribution', 12, 16]).toString('base64url')
  const verdict = {
    requestDetails: { timestampMillis: String(+now), requestHash, requestPackageName: packageName },
    appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName },
    accountDetails: { appLicensingVerdict: 'LICENSED' },
    deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
  }
  assert.equal(validPlayVerdict(verdict, packageName, requestHash, +now), true)
  assert.equal(validPlayVerdict(verdict, packageName, requestHash, +now + 301000), false)
  assert.equal(validPlayVerdict(verdict, packageName, 'another-request', +now), false)
  assert.equal(validPlayVerdict({ ...verdict, accountDetails: {} }, packageName, requestHash, +now), false)
  const visit = { createdAt: start, expiresAt: end }
  assert.equal(matchesPlayInstallation(visit, +start / 1000, +now / 1000, +now), true)
  assert.equal(matchesPlayInstallation(visit, +start / 1000 - 20, +now / 1000, +now), false)
  assert.equal(matchesPlayInstallation(visit, +now / 1000, +start / 1000, +now), false)
  assert.equal(matchesAppleAcquisition(visit, +now), true)
  assert.equal(matchesAppleAcquisition(visit, +start - 1), false)
  assert.equal(matchesAppleAcquisition(visit, +end), false)
})

test('poster uses the configured percentage and physical A4 and A5 canvas sizes', () => {
  const a4 = posterSvg({ percentage: 10 }, 'a4')
  assert.match(a4, /width="210mm" height="297mm"/)
  assert.match(a4, /GET 10% OFF/)
  const a5 = posterSvg({ percentage: 15 }, 'a5')
  assert.match(a5, /width="148mm" height="210mm"/)
  assert.match(a5, /GET 15% OFF/)
  assert.match(promotionQrSvg(), /<path /)
  assert.equal(new Resvg(a5, { fitTo: { mode: 'width', value: 1748 } }).render().width, 1748)
})

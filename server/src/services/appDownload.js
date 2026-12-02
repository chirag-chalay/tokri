import { prisma } from '../lib/prisma.js'

export const smartAppUrl = 'https://tokriii.com/app'

const select = { googlePlayUrl: true, appleAppStoreUrl: true, automaticRedirect: true }
const where = { id: 1 }
const packageName = /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/
const appStorePath = /^\/(?:[a-z]{2}\/)?app\/(?:[a-z0-9%_-]+\/)?id\d+\/?$/i

function validGooglePlayListing(url) {
  const ids = url.searchParams.getAll('id')
  return url.hostname === 'play.google.com' && url.pathname === '/store/apps/details' &&
    ids.length === 1 && packageName.test(ids[0])
}

function validAppStoreListing(url) {
  return ['apps.apple.com', 'itunes.apple.com'].includes(url.hostname) && appStorePath.test(url.pathname)
}

function readStoreUrl(value, isListing) {
  if (value == null || typeof value !== 'string') return null
  const input = value.trim()
  if (!/^https:\/\//i.test(input) || input.length > 2048 || /[\x00-\x20\x7f\\]/.test(input)) return null

  try {
    const url = new URL(input)
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        url.href.length <= 2048 && isListing(url)) return url.href
  } catch {
    // Invalid URL.
  }
  return null
}

export function validateAppDownloadSettings(payload) {
  if (typeof payload?.automaticRedirect !== 'boolean') {
    return { error: 'Choose whether to enable automatic redirects.' }
  }
  const googlePlayUrl = readStoreUrl(payload.googlePlayUrl, validGooglePlayListing)
  const appleAppStoreUrl = readStoreUrl(payload.appleAppStoreUrl, validAppStoreListing)
  if (!googlePlayUrl && payload.googlePlayUrl !== null && payload.googlePlayUrl !== '') {
    return { error: 'Enter an official HTTPS Google Play app listing URL.' }
  }
  if (!appleAppStoreUrl && payload.appleAppStoreUrl !== null && payload.appleAppStoreUrl !== '') {
    return { error: 'Enter an official HTTPS Apple App Store app listing URL.' }
  }
  return { settings: { googlePlayUrl, appleAppStoreUrl, automaticRedirect: payload.automaticRedirect } }
}

export async function readAppDownloadSettings() {
  const settings = await prisma.appDownloadSetting.findUnique({ where, select })
  return {
    googlePlayUrl: readStoreUrl(settings?.googlePlayUrl, validGooglePlayListing),
    appleAppStoreUrl: readStoreUrl(settings?.appleAppStoreUrl, validAppStoreListing),
    automaticRedirect: settings?.automaticRedirect ?? true,
  }
}

export function saveAppDownloadSettings(settings) {
  return prisma.appDownloadSetting.upsert({
    where,
    create: { ...where, ...settings },
    update: settings,
    select,
  })
}

export function detectAppDownloadDevice(userAgent = '', platform = '') {
  const hint = platform.replaceAll('"', '').trim()
  if (/\bAndroid\b/i.test(userAgent) || /^Android$/i.test(hint)) return 'android'
  if (/\b(?:iPhone|iPad|iPod)\b/i.test(userAgent) || /^iOS$/i.test(hint)) return 'ios'
  if (/\bMacintosh\b/i.test(userAgent) && /\bAppleWebKit\b/i.test(userAgent)) return 'possible-ipad'
  return null
}

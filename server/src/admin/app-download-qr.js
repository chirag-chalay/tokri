import { ForbiddenError } from 'adminjs'
import qrcode from 'qrcode-generator'
import { prisma } from '../lib/prisma.js'
import { logContext } from '../monitoring/index.js'
import {
  readAppDownloadSettings,
  saveAppDownloadSettings,
  smartAppUrl,
  validateAppDownloadSettings,
} from '../services/appDownload.js'
import { campaignCanActivate, getCampaign, getCampaignReport, mandatoryRules, promotionUrl, saveCampaign, validateCampaign } from '../services/appQrCampaign.js'
import { posterSvg, servePromotionArtwork } from '../services/appQrPoster.js'
import { hasPermission } from './permissions.js'

export function generateAppDownloadQr() {
  const qr = qrcode(0, 'H')
  qr.addData(smartAppUrl)
  qr.make()
  return qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true, title: 'Download the Tokriii App' })
}

async function assertSettingsAdmin(currentAdmin) {
  const admin = currentAdmin?.id && await prisma.user.findUnique({
    where: { id: currentAdmin.id },
    select: { isActive: true, role: true, permissions: { select: { manageSettings: true } } },
  })
  if (!admin?.isActive || !['staff', 'admin', 'super_admin'].includes(admin.role) || !hasPermission(admin, 'manageSettings')) {
    throw new ForbiddenError('You need the Manage settings permission to edit App Download QR.')
  }

}

export async function appDownloadQrHandler(request, response, { currentAdmin, _admin }) {
  await assertSettingsAdmin(currentAdmin)
  response.setHeader('Cache-Control', 'no-store')
  if (request.method === 'get') {
    const [settings, campaign, report] = await Promise.all([readAppDownloadSettings(), getCampaign(), getCampaignReport()])
    return { settings, smartUrl: smartAppUrl, qrSvg: generateAppDownloadQr(), promotion: {
      campaign, report, mandatoryRules, ready: campaignCanActivate(), url: promotionUrl,
      artworkBase: `${_admin.options.rootPath}/app-download-poster`,
    } }
  }

  const headers = logContext.getStore()?.req?.headers ?? request.headers ?? {}
  if (request.method !== 'post' || headers['x-tokri-app-download'] !== '1' ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
    throw new ForbiddenError('Open App Download QR from the backoffice.')
  }

  if (request.payload?.campaign) {
    const { settings, error } = validateCampaign(request.payload.campaign)
    if (error) return { error }
    const existing = await getCampaign()
    if (settings.enabled && (!campaignCanActivate() || !existing.historyBackfilledAt)) {
      return { error: 'Activation is unavailable until historical backfill and real-device verification are complete.' }
    }
    await saveCampaign(settings)
    return { campaign: await getCampaign() }
  }

  const { settings, error } = validateAppDownloadSettings(request.payload)
  if (error) return { error }
  return { settings: await saveAppDownloadSettings(settings) }
}

export async function downloadAppQrPoster(req, res, next) {
  try {
    await assertSettingsAdmin(req.session?.adminUser)
    res.set('Cache-Control', 'no-store')
    const campaign = await getCampaign()
    if (req.params.exportName === 'preview.svg') {
      return res.type('svg').send(posterSvg(campaign, 'a4'))
    }
    return servePromotionArtwork(res, campaign, req.params.exportName)
  } catch (error) {
    return next(error)
  }
}

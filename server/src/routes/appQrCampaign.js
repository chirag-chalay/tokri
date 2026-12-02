import { Router } from 'express'
import { detectAppDownloadDevice, readAppDownloadSettings } from '../services/appDownload.js'
import { addPlayReferrer, createCampaignVisit, validToken } from '../services/appQrCampaign.js'

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

export function buildAppQrCampaignRouter({
  readSettings = readAppDownloadSettings,
  createVisit = createCampaignVisit,
} = {}) {
  const router = Router()
  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    })
    next()
  })

  router.get('/', async (req, res) => {
    res.vary('User-Agent').vary('Sec-CH-UA-Platform')
    const device = detectAppDownloadDevice(req.get('User-Agent'), req.get('Sec-CH-UA-Platform'))
    try {
      const [stores, visit] = await Promise.all([readSettings(), createVisit(device)])
      if (!visit.active && !visit.pilot) return res.redirect(302, '/app')
      const { googlePlayUrl, appleAppStoreUrl } = stores
      if (device === 'android' && googlePlayUrl && visit.token) {
        return res.redirect(302, addPlayReferrer(googlePlayUrl, visit.token))
      }
      const continuation = ['ios', 'possible-ipad'].includes(device) && validToken(visit.token) ? visit.token : null
      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
      return res.type('html').send(`<!doctype html><html lang="en-IN"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
        <title>Tokriii app offer</title>
        <style>*{box-sizing:border-box}body{margin:0;padding:1.5rem;min-height:100vh;display:grid;place-items:center;background:#f8f6ed;color:#173d2d;font:1rem system-ui,sans-serif}
        main{max-width:34rem;padding:clamp(1rem,5vw,3rem);border:1px solid #deeadf;border-radius:1.5rem;background:#fff;text-align:center}
        a{display:inline-block;color:#065f46;font-weight:700;margin:.5rem}input{width:min(100%,28rem);margin-top:.5rem;padding:.5rem;border:1px solid #65776d;border-radius:.25rem}</style>
        </head><body><main>
        <img src="/app/logo.png" width="130" alt="Tokriii">
        ${visit.pilot
          ? '<h1>Verify your Tokriii app install</h1><p>This test verifies installation evidence. Checkout prices are unchanged.</p>'
          : `<h1>Get ${visit.campaign.percentage}% off your first eligible app order</h1>
            <p>Exclusive for verified first-time app users. One-time offer. Reinstallations are not eligible.</p>`}
        ${appleAppStoreUrl ? `<a href="${escape(appleAppStoreUrl)}">Download on the App Store</a>` : ''}
        ${googlePlayUrl ? `<a href="${escape(googlePlayUrl)}">Get it on Google Play</a>` : ''}
        ${continuation ? `<p><label>Keep this page open. After installing, copy this code into the Tokriii app to verify your offer.
        <input value="${continuation}" readonly spellcheck="false" autocomplete="off"></label></p>` : '<p>Open the original QR on your phone to start verification.</p>'}
        </main></body></html>`)
    } catch {
      // Download access remains available if attribution cannot be recorded.
      return res.redirect(302, '/app')
    }
  })
  return router
}

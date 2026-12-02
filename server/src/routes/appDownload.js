import { Router } from 'express'
import { fileURLToPath } from 'node:url'
import { detectAppDownloadDevice, readAppDownloadSettings } from '../services/appDownload.js'

import { buildAppQrCampaignRouter } from './appQrCampaign.js'

const logo = fileURLToPath(new URL('../admin/assets/tokri-logo.png', import.meta.url))
const appleBadge = fileURLToPath(new URL('../assets/app-download/app-store.svg', import.meta.url))
const googleBadge = fileURLToPath(new URL('../assets/app-download/google-play.png', import.meta.url))

function storeButton(url, id, asset, label) {
  if (!url) return ''
  const href = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return `<a id="${id}" href="${href}"><img src="/app/${asset}" alt="${label}"></a>`
}

function landingPage({ googlePlayUrl, appleAppStoreUrl }, checkIPad) {
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Download the Tokriii App</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/fonts/fonts.css">
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center;
    padding: clamp(16px, 5vw, 48px); color: #173d2d; text-align: center;
    font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
    background: radial-gradient(ellipse at 12% 8%, #e1efe5, transparent 60%),
      radial-gradient(ellipse at 90% 92%, #f4ecd5, transparent 60%), #f8faf5;
  }
  main {
    width: min(100%, 670px); padding: clamp(26px, 6vw, 64px);
    border: 1px solid #deeadf; border-radius: 28px; background: #fff;
    box-shadow: 0 20px 72px #173d2d12;
  }
  .logo { display: block; width: min(168px, 64%); height: auto; margin: 0 auto 24px; }
  h1 { margin: 0; font-size: clamp(2rem, 6vw, 3.25rem); letter-spacing: -.055em; line-height: 1.1; }
  p { margin: 16px 0 0; color: #435c50; line-height: 1.6; }
  .stores { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; margin-top: 24px; }
  .stores a { display: grid; place-items: center; border-radius: 7px; }
  .stores a:focus-visible { outline: 3px solid #047857; outline-offset: 3px; }
  .stores img { display: block; height: 44px; width: auto; }
  #google-play img { height: 64px; }
</style>
</head>
<body>
<main>
  <img class="logo" src="/app/logo.png" width="512" height="255" alt="Tokriii">
  <h1>Download the Tokriii App</h1>
  <p>Shop Premium &amp; Exotic Fruits Anytime.</p>
  ${googlePlayUrl || appleAppStoreUrl ? `<div class="stores">
    ${storeButton(appleAppStoreUrl, 'app-store', 'app-store.svg', 'Download on the App Store')}
    ${storeButton(googlePlayUrl, 'google-play', 'google-play.png', 'Get it on Google Play')}
  </div>` : '<p>App download links are currently unavailable.</p>'}
</main>
${checkIPad ? '<script src="/app/ipad.js"></script>' : ''}
</body>
</html>`
}

export function buildAppDownloadRouter({ readSettings = readAppDownloadSettings } = {}) {
  const router = Router()
  router.use((_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow')
    next()
  })

  router.use('/qr', buildAppQrCampaignRouter())

  router.get('/', async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store, max-age=0')
    res.vary('User-Agent').vary('Sec-CH-UA-Platform')
    try {
      const settings = await readSettings()
      const device = settings.automaticRedirect && req.query.preview !== '1'
        ? detectAppDownloadDevice(req.get('User-Agent'), req.get('Sec-CH-UA-Platform'))
        : null
      const target = device === 'android' ? settings.googlePlayUrl : device === 'ios' ? settings.appleAppStoreUrl : null
      if (target) return res.redirect(302, target)

      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'")
      return res.type('html').send(landingPage(settings, device === 'possible-ipad' && settings.appleAppStoreUrl))
    } catch (error) {
      return next(error)
    }
  })

  router.get('/logo.png', (_req, res) => res.sendFile(logo))
  router.get('/app-store.svg', (_req, res) => res.sendFile(appleBadge))
  router.get('/google-play.png', (_req, res) => res.sendFile(googleBadge))
  router.get('/ipad.js', (_req, res) => {
    // In desktop browsing mode Safari can send the same User-Agent as a Mac.
    res.type('js').send(`if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) {
      const store = document.getElementById('app-store')
      if (store) window.location.replace(store.href)
    }`)
  })
  return router
}

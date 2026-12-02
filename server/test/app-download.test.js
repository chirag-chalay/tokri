import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { buildAppDownloadRouter } from '../src/routes/appDownload.js'
import { validateAppDownloadSettings } from '../src/services/appDownload.js'

const googlePlayUrl = 'https://play.google.com/store/apps/details?id=com.example.fruits&hl=en'
const appleAppStoreUrl = 'https://apps.apple.com/in/app/example-fruits/id1234567890'
const configured = { googlePlayUrl, appleAppStoreUrl, automaticRedirect: true }

const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36'
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const ipad = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const desktopIPad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'
const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

test('settings accept official app listings and cleared links', () => {
  assert.deepEqual(validateAppDownloadSettings(configured), { settings: configured })
  assert.deepEqual(validateAppDownloadSettings({ googlePlayUrl: '', appleAppStoreUrl: null, automaticRedirect: false }), {
    settings: { googlePlayUrl: null, appleAppStoreUrl: null, automaticRedirect: false },
  })

  for (const value of [
    'https://play.google.com.example.com/store/apps/details?id=com.example.fruits',
    'https://play.google.com@other.example/store/apps/details?id=com.example.fruits',
    'http://play.google.com/store/apps/details?id=com.example.fruits',
    'https:play.google.com/store/apps/details?id=com.example.fruits',
    'https://play.google.com:8080/store/apps/details?id=com.example.fruits',
    'https://play.google.com/store/apps',
    'https://play.google.com/store/apps/details?id=com.example.fruits&id=com.example.other',
    'https://play.google.com/store/apps/details?id=',
  ]) {
    assert.ok(validateAppDownloadSettings({ ...configured, googlePlayUrl: value }).error, value)
  }

  for (const value of [
    'https://apps.apple.com.example.com/in/app/example-fruits/id1234567890',
    'https://apps.apple.com/in/movie/example/id1234567890',
    'https://apps.apple.com/in/app/example-fruits',
    'javascript:alert(1)',
  ]) {
    assert.ok(validateAppDownloadSettings({ ...configured, appleAppStoreUrl: value }).error, value)
  }
  assert.ok(validateAppDownloadSettings({ ...configured, automaticRedirect: 'false' }).error)
})

test('the public route serves device-specific temporary redirects and always uses current settings', async (t) => {
  let settings = configured
  const app = express()
  app.use('/app', buildAppDownloadRouter({ readSettings: async () => settings }))
  const listener = app.listen(0, '127.0.0.1')
  t.after(() => listener.close())
  await once(listener, 'listening')
  const origin = `http://127.0.0.1:${listener.address().port}`

  async function request(userAgent, query = '', platform) {
    const response = await fetch(`${origin}/app${query}`, {
      headers: { 'User-Agent': userAgent, ...(platform && { 'Sec-CH-UA-Platform': platform }) },
      redirect: 'manual',
    })
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.match(response.headers.get('x-robots-tag'), /noindex/)
    return { status: response.status, location: response.headers.get('location'), body: await response.text() }
  }

  for (const [userAgent, url, platform] of [
    [android, googlePlayUrl],
    [iphone, appleAppStoreUrl],
    [ipad, appleAppStoreUrl],
    ['Reduced', googlePlayUrl, '"Android"'],
  ]) {
    const result = await request(userAgent, '', platform)
    assert.equal(result.status, 302)
    assert.equal(result.location, url)
  }

  for (const userAgent of [desktop, 'Unknown']) {
    const result = await request(userAgent)
    assert.equal(result.status, 200)
    assert.match(result.body, /Download the Tokriii App/)
    assert.ok(result.body.includes(googlePlayUrl.replaceAll('&', '&amp;')))
    assert.ok(result.body.includes(appleAppStoreUrl))
    assert.doesNotMatch(result.body, /ipad\.js/)
  }

  assert.match((await request(desktopIPad)).body, /ipad\.js/)
  const preview = await request(desktopIPad, '?preview=1')
  assert.equal(preview.status, 200)
  assert.doesNotMatch(preview.body, /ipad\.js/)
  assert.equal((await request(iphone, '?preview=1')).status, 200)

  settings = { ...configured, googlePlayUrl: null }
  const missingAndroid = await request(android)
  assert.equal(missingAndroid.status, 200)
  assert.ok(missingAndroid.body.includes(appleAppStoreUrl))
  assert.doesNotMatch(missingAndroid.body, /id="google-play"/)

  settings = { ...configured, appleAppStoreUrl: null }
  assert.equal((await request(iphone)).status, 200)
  assert.doesNotMatch((await request(desktopIPad)).body, /ipad\.js/)

  settings = { googlePlayUrl: null, appleAppStoreUrl: null, automaticRedirect: true }
  assert.match((await request(ipad)).body, /links are currently unavailable/)

  const updated = 'https://play.google.com/store/apps/details?id=com.example.updated'
  settings = { ...configured, googlePlayUrl: updated }
  assert.equal((await request(android)).location, updated)

  settings = { ...settings, automaticRedirect: false }
  assert.equal((await request(android)).status, 200)
  assert.doesNotMatch((await request(desktopIPad)).body, /ipad\.js/)
})

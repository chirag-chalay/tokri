import React, { useEffect, useState } from 'react'
import { ApiClient, useNotice } from 'adminjs'
import { Box, Button, H4 } from '@adminjs/design-system'

const api = new ApiClient()
const pageName = 'appDownloadQr'
const storeFields = [
  ['googlePlayUrl', 'Google Play Store URL'],
  ['appleAppStoreUrl', 'Apple App Store URL'],
]

function printQr(qrSvg, smartUrl) {
  const page = window.open('', '_blank', 'width=560,height=670')
  if (!page) return false

  page.opener = null
  page.document.open()
  page.document.write(`<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><title>Tokriii App Download QR</title>
    <style>
      @page { margin: 16mm; }
      body { background: white; color: black; font: 16px system-ui, sans-serif; text-align: center; }
      main { break-inside: avoid; }
      svg { display: block; width: 72mm; max-width: 100%; height: auto; margin: 0 auto; shape-rendering: crispEdges; }
      h1 { font-size: 1.5rem; margin: 1rem 0 .5rem; }
      p { margin: 0; }
    </style>
    </head><body><main><h1>Download the Tokriii App</h1>${qrSvg}<p>${smartUrl}</p></main></body></html>`)
  page.document.close()
  page.focus()
  page.print()
  return true
}

export default function AppDownloadQr() {
  const [preview, setPreview] = useState(null)
  const [promotion, setPromotion] = useState(null)
  const [settings, setSettings] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const addNotice = useNotice()

  useEffect(() => {
    let ignore = false
    api.getPage({ pageName }).then(({ data }) => {
      if (ignore) return
      setPreview({ smartUrl: data.smartUrl, qrSvg: data.qrSvg })
      setSettings(data.settings)
      setPromotion(data.promotion)
    }).catch(() => {
      if (!ignore) setLoadError(true)
    })
    return () => { ignore = true }
  }, [])

  function update(key, value) {
    setSettings((current) => ({ ...current, [key]: value }))
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    try {
      const { data } = await api.getPage({
        pageName,
        method: 'POST',
        headers: { 'X-Tokri-App-Download': '1' },
        data: settings,
      })
      if (data.error) {
        addNotice({ message: data.error, type: 'error' })
        return
      }
      setSettings(data.settings)
      addNotice({ message: 'App download settings saved.', type: 'success' })
    } catch {
      addNotice({ message: 'App download settings could not be saved.', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(preview.smartUrl)
      addNotice({ message: 'Smart URL copied.', type: 'success' })
    } catch {
      const input = document.getElementById('app-download-smart-url')
      input.focus()
      input.select()
      addNotice({ message: 'Copy the selected Smart URL.', type: 'error' })
    }
  }

  return (
    <Box p="xl">
      <H4>App Download QR</H4>
      {loadError ? <p role="alert">App download settings could not be loaded.</p> : !settings ? (
        <p>Loading app download settings…</p>
      ) : (
        <>
          <form onSubmit={save}>
            <fieldset disabled={saving} className="tokri-coupon-card">
              <legend>App stores</legend>
              {storeFields.map(([key, label]) => (
                <label key={key} className="tokri-coupon-label">
                  {label}
                  <input
                    className="tokri-coupon-input"
                    type="url"
                    maxLength={2048}
                    value={settings[key] || ''}
                    onChange={(event) => update(key, event.target.value)}
                  />
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  role="switch"
                  checked={settings.automaticRedirect}
                  onChange={(event) => update('automaticRedirect', event.target.checked)}
                /> Enable Automatic Redirect
              </label>
              <Box mt="lg">
                <Button type="submit" variant="primary">{saving ? 'Saving…' : 'Save & Update'}</Button>
              </Box>
            </fieldset>
          </form>

          <fieldset className="tokri-coupon-card">
            <legend>QR code preview</legend>
            <div style={{ width: 200, maxWidth: '100%' }} dangerouslySetInnerHTML={{ __html: preview.qrSvg }} />
            <label className="tokri-coupon-label">
              Smart URL
              <input id="app-download-smart-url" className="tokri-coupon-input" value={preview.smartUrl} readOnly />
            </label>
            <Box display="flex" flexWrap="wrap" gap="md" mt="lg">
              <Button type="button" onClick={copy}>Copy Smart URL</Button>
              <Button type="button" onClick={() => {
                if (!printQr(preview.qrSvg, preview.smartUrl)) {
                  addNotice({ message: 'Allow pop-ups for the backoffice to print the QR code.', type: 'error' })
                }
              }}>Print QR Code</Button>
              <Button as="a" href="/app?preview=1" target="_blank" rel="noopener noreferrer">Preview Landing Page</Button>
            </Box>
          </fieldset>
          {promotion && <PromotionSettings promotion={promotion} addNotice={addNotice} />}
        </>
      )}
    </Box>
  )
}

function localDate(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

const campaignFields = [
  ['percentage', 'Discount percentage', 1, 100, 1],
  ['attributionMinutes', 'Attribution validity (minutes)', 5, 10080, 1],
  ['minimumOrder', 'Minimum merchandise value (₹)', 0, 99999999.99, 0.01],
  ['maximumDiscount', 'Maximum discount (₹)', 0.01, 99999999.99, 0.01],
]
const reportFields = [
  ['visits', 'Promotional QR link visits'], ['verified', 'Verified acquisitions'], ['eligible', 'Eligible customers'],
  ['rejected', 'Rejected claims'], ['reinstalls', 'Known reinstall attempts'], ['redeemed', 'Redeemed discounts'],
  ['unproven', 'Claims with unverified prior history'],
  ['revenue', 'Revenue from redeemed orders (₹)'],
]

function PromotionSettings({ promotion, addNotice }) {
  const [campaign, setCampaign] = useState(promotion.campaign)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const update = (key, value) => setCampaign(current => ({ ...current, [key]: value }))
  async function save(event) {
    event.preventDefault()
    setSaving(true)
    try {
      const { data } = await api.getPage({
        pageName, method: 'POST', headers: { 'X-Tokri-App-Download': '1' }, data: { campaign },
      })
      if (data.error) throw new Error(data.error)
      setCampaign(data.campaign)
      setRevision(value => value + 1)
      addNotice({ message: 'QR discount settings saved.', type: 'success' })
    } catch (error) {
      addNotice({ message: error.message || 'QR discount settings could not be saved.', type: 'error' })
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <form onSubmit={save}>
        <fieldset className="tokri-coupon-card" disabled={saving}>
          <legend>QR Discount</legend>
          <label><input type="checkbox" role="switch" checked={campaign.enabled}
            disabled={!campaign.enabled && (!promotion.ready || !campaign.historyBackfilledAt)}
            onChange={event => update('enabled', event.target.checked)} /> Enable QR Discount</label>
          {!promotion.ready && <p>Activation is locked pending real-device verification.</p>}
          <ul>{promotion.mandatoryRules.map(rule => <li key={rule}>{rule} (required)</li>)}</ul>
          {campaignFields.map(([key, label, min, max, step]) => (
            <label className="tokri-coupon-label" key={key}>{label}
              <input className="tokri-coupon-input" type="number" min={min} max={max} step={step}
                required={key !== 'maximumDiscount'} value={campaign[key] ?? ''}
                onChange={event => update(key, event.target.value === '' ? null : event.target.valueAsNumber)} />
            </label>
          ))}
          {['startsAt', 'endsAt'].map(key => (
            <label className="tokri-coupon-label" key={key}>{key === 'startsAt' ? 'Campaign start' : 'Campaign end'}
              <input className="tokri-coupon-input" type="datetime-local" value={localDate(campaign[key])}
                onChange={event => update(key, event.target.value ? new Date(event.target.value).toISOString() : null)} />
            </label>
          ))}
          <label><input type="checkbox" checked={campaign.allowCouponStacking}
            onChange={event => update('allowCouponStacking', event.target.checked)} /> Allow coupon stacking</label>
          <Box mt="lg"><Button type="submit" variant="primary">Save QR Discount</Button></Box>
        </fieldset>
      </form>
      <fieldset className="tokri-coupon-card">
        <legend>Promotional QR Poster</legend>
        <p>{promotion.url}</p>
        <img src={`${promotion.artworkBase}/preview.svg?v=${revision}`} width="260" alt="Promotional QR poster preview" />
        <Box mt="md" display="flex" flexWrap="wrap" gap="md">
          {['a4.pdf', 'a5.pdf', 'a4.png', 'a5.png', 'qr.svg'].map(file => (
            <Button key={file} as="a" href={`${promotion.artworkBase}/${file}`}>
              {file === 'qr.svg' ? 'QR SVG' : file.replace('.', ' ').toUpperCase()}
            </Button>
          ))}
        </Box>
      </fieldset>
      <fieldset className="tokri-coupon-card">
        <legend>Campaign reporting</legend>
        <dl>{reportFields.map(([key, label]) => (
          <React.Fragment key={key}><dt>{label}</dt><dd>{promotion.report[key].toLocaleString('en-IN')}</dd></React.Fragment>
        ))}</dl>
      </fieldset>
    </>
  )
}

import { readFileSync } from 'node:fs'
import PDFDocument from 'pdfkit'
import svgToPdf from 'svg-to-pdfkit'
import { Resvg } from '@resvg/resvg-js'
import qrcode from 'qrcode-generator'
import { promotionUrl } from './appQrCampaign.js'

const asset = (path) => readFileSync(new URL(path, import.meta.url))
const logo = asset('../admin/assets/tokri-logo.png')
const google = asset('../assets/app-download/google-play.png')
const apple = asset('../assets/app-download/app-store.svg').toString()
const pngUri = (image) => 'data:image/png;base64,' + image.toString('base64')
const sizes = { a4: { mm: [210, 297], px: 2480 }, a5: { mm: [148, 210], px: 1748 } }
const qr = qrcode(0, 'H')
qr.addData(promotionUrl)
qr.make()

export function promotionQrSvg() {
  return qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true, title: 'Tokriii promotional app QR' })
}

function qrAt(x, y, size) {
  return promotionQrSvg().replace('<svg ', `<svg x="${x}" y="${y}" width="${size}" height="${size}" `)
}

export function posterSvg(campaign, size) {
  const [width, height] = sizes[size].mm
  const appleBadge = apple.replace(/^.*?(?=<svg)/s, '').replace(/^<svg\b[^>]*>/, '<svg x="162" y="669" width="128" height="43" viewBox="0 0 120 40">')
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}mm" height="${height}mm" viewBox="0 0 600 849">
    <rect width="600" height="849" fill="#f8f6ed"/>
    <rect x="17" y="17" width="566" height="815" rx="27" fill="none" stroke="#186544" stroke-width="2"/>
    <rect x="30" y="30" width="540" height="789" rx="23" fill="#153d2c"/>
    <rect x="62" y="62" width="476" height="726" rx="18" fill="#f8f6ed"/>
    <image x="226" y="82" width="148" height="74" xlink:href="${pngUri(logo)}"/>
    <g font-family="sans-serif" text-anchor="middle">
      <text x="300" y="227" font-size="64" font-weight="700" fill="#153d2c">GET ${campaign.percentage}% OFF</text>
      <text x="300" y="269" font-size="24" font-weight="700" fill="#355746">Scan. Download. Shop Fresh.</text>
      <text x="300" y="597" font-size="20" font-weight="700" fill="#153d2c">Exclusive for first-time app users.</text>
      <text x="300" y="632" font-size="15" fill="#355746">One-time offer. Reinstallations are not eligible.</text>
      <text x="300" y="752" font-size="14" fill="#355746">tokriii.com/app/qr</text>
    </g>
    ${qrAt(171, 305, 258)}
    ${appleBadge}
    <image x="298" y="657" width="159" height="62" xlink:href="${pngUri(google)}"/>
  </svg>`
}

export function servePromotionArtwork(res, campaign, exportName) {
  if (exportName === 'qr.svg') {
    return res.attachment('tokriii-promotion-qr.svg').type('svg').send(promotionQrSvg())
  }
  const match = /^(a4|a5)\.(png|pdf)$/.exec(exportName)
  if (!match) return res.sendStatus(404)
  const [, size, format] = match
  const artwork = posterSvg(campaign, size)
  res.attachment(`tokriii-qr-poster-${size}.${format}`)
  if (format === 'png') {
    return res.type('png').send(new Resvg(artwork, {
      fitTo: { mode: 'width', value: sizes[size].px },
    }).render().asPng())
  }
  const dimensions = sizes[size].mm.map(mm => mm * 72 / 25.4)
  const doc = new PDFDocument({ size: dimensions, margin: 0 })
  res.type('pdf')
  doc.pipe(res)
  svgToPdf(doc, artwork, 0, 0, {
    width: dimensions[0], height: dimensions[1], assumePt: true,
    fontCallback: (_family, bold) => bold ? 'Helvetica-Bold' : 'Helvetica',
  })
  doc.end()
}

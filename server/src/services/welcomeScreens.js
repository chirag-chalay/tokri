import { randomUUID } from 'node:crypto'
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import sharp from 'sharp'
import { prisma } from '../lib/prisma.js'
import { toPublicAssetUrl } from '../utils/formatters.js'

export const welcomeChannels = ['app', 'website']
const uploadDir = fileURLToPath(new URL('../../uploads/welcome-screens/', import.meta.url))
const uploadLimit = 5 * 1024 * 1024
const formats = new Set(['jpeg', 'png', 'webp'])

function invalidImage(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export async function optimizeWelcomeImage(filePath, channel = 'app') {
  if (!filePath || (await stat(filePath)).size > uploadLimit) {
    throw invalidImage('Select an image no larger than 5 MB.')
  }
  const image = sharp(filePath, { limitInputPixels: 20_000_000 })
  const metadata = await image.metadata().catch(() => null)
  if (!metadata || !formats.has(metadata.format) || (metadata.pages ?? 1) !== 1) {
    throw invalidImage('Select a JPG, PNG or WebP still image.')
  }
  if (channel === 'app' && metadata.width !== metadata.height) {
    throw invalidImage('The app image must be square (1:1).')
  }
  const [maxWidth, maxHeight] = channel === 'website' ? [1200, 900] : [1080, 1080]
  return image.autoOrient()
    .resize(maxWidth, maxHeight, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()
    .catch(() => { throw invalidImage('The image could not be read. Try exporting it again.') })
}

function formatWelcomeScreen(row) {
  return {
    enabled: Boolean(row?.enabled && row.imagePath),
    imageUrl: toPublicAssetUrl(row?.imagePath),
  }
}

export async function readWelcomeScreen(channel) {
  return formatWelcomeScreen(await prisma.welcomeScreen.findUnique({ where: { channel } }))
}

export async function publishWelcomeScreen(channel, filePath) {
  const image = await optimizeWelcomeImage(filePath, channel)
  const filename = `${randomUUID()}.webp`
  const imagePath = `/uploads/welcome-screens/${filename}`
  const destination = join(uploadDir, filename)
  await mkdir(uploadDir, { recursive: true })
  await writeFile(destination, image, { flag: 'wx' })
  try {
    return formatWelcomeScreen(await prisma.welcomeScreen.upsert({
      where: { channel },
      create: { channel, imagePath, enabled: true },
      update: { imagePath, enabled: true },
    }))
  } catch (error) {
    await unlink(destination).catch(() => {})
    throw error
  }
}

export async function setWelcomeScreenEnabled(channel, enabled) {
  if (!enabled) {
    return formatWelcomeScreen(await prisma.welcomeScreen.upsert({
      where: { channel },
      create: { channel, enabled: false },
      update: { enabled: false },
    }))
  }
  const result = await prisma.welcomeScreen.updateMany({
    where: { channel, imagePath: { not: null } },
    data: { enabled: true },
  })
  if (!result.count) throw invalidImage('Upload and publish an image first.')
  return readWelcomeScreen(channel)
}

export function publicWelcomeScreen(channel) {
  return async (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const screen = await readWelcomeScreen(channel)
      return res.json({ welcome: screen.enabled ? { imageUrl: screen.imageUrl } : null })
    } catch (error) {
      return next(error)
    }
  }
}

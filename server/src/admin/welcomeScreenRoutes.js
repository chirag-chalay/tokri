import { Router } from 'express'
import { unlink } from 'node:fs/promises'
import { prisma } from '../lib/prisma.js'
import { hasPermission } from './permissions.js'
import { publishWelcomeScreen, readWelcomeScreen, setWelcomeScreenEnabled, welcomeChannels } from '../services/welcomeScreens.js'

export function buildWelcomeScreenRoutes() {
  const router = Router()

  router.use('/:channel', async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const adminId = req.session?.adminUser?.id
      const admin = adminId && await prisma.user.findUnique({
        where: { id: adminId },
        include: { permissions: true },
      })
      if (!admin?.isActive || !hasPermission(admin, 'manageContent')) {
        return res.status(403).json({ message: 'You need permission to manage content.' })
      }
      if (!welcomeChannels.includes(req.params.channel)) return res.sendStatus(404)
      if (req.method !== 'GET' && (req.get('X-Tokri-Welcome') !== '1' ||
          (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin'))) {
        return res.status(403).json({ message: 'Open this page from the Tokriii backoffice.' })
      }
      return next()
    } catch (error) {
      return next(error)
    }
  })

  router.get('/:channel', async (req, res, next) => {
    try {
      return res.json(await readWelcomeScreen(req.params.channel))
    } catch (error) {
      return next(error)
    }
  })

  router.post('/:channel/publish', async (req, res, next) => {
    const files = Object.values(req.files || {}).flat()
    try {
      const filePath = files.length === 1 && (files[0]?.filepath || files[0]?.path)
      if (!filePath) return res.status(400).json({ message: 'Select one image to publish.' })
      return res.json(await publishWelcomeScreen(req.params.channel, filePath))
    } catch (error) {
      return next(error)
    } finally {
      await Promise.all(files.map((file) => {
        const temporaryPath = file?.filepath || file?.path
        return temporaryPath ? unlink(temporaryPath).catch(() => {}) : null
      }))
    }
  })

  router.post('/:channel/:action', async (req, res, next) => {
    try {
      if (!['enable', 'disable'].includes(req.params.action)) return res.sendStatus(404)
      return res.json(await setWelcomeScreenEnabled(req.params.channel, req.params.action === 'enable'))
    } catch (error) {
      return next(error)
    }
  })

  router.use((error, _req, res, next) => {
    if (error?.status === 400) return res.status(400).json({ message: error.message })
    return next(error)
  })
  return router
}

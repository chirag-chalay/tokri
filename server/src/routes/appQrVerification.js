import { Router } from 'express'
import { addressSearchLimit } from '../middleware/addressSearchLimit.js'
import { requireCustomer } from '../middleware/customerAuth.js'
import { campaignCanActivate, verificationPilotEnabled } from '../services/appQrCampaign.js'
import { createProofChallenge, inspectProof, verificationAvailable } from '../services/appQrVerification.js'
import { verifyCustomerToken } from '../services/jwt.js'

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

router.get('/status', (req, res) => {
  res.json({
    verificationAvailable: verificationAvailable(req.get('X-App-Platform')),
    continuationAvailable: campaignCanActivate() || verificationPilotEnabled(),
  })
})

router.use(addressSearchLimit({ limit: 20, message: 'Too many verification requests. Try again shortly.' }), requireCustomer, (req, res, next) => {
  const bearer = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!bearer || req.verifiedLogCustomer?.id !== req.customer.id) {
    return res.status(401).json({ status: 'unavailable' })
  }
  try {
    const token = verifyCustomerToken(bearer)
    if (token.role !== 'customer' || token.phone !== req.customer.phone) return res.status(401).json({ status: 'unavailable' })
    return next()
  } catch {
    return res.status(401).json({ status: 'unavailable' })
  }
})
router.post('/challenge', async (req, res) => {
  try {
    const challenge = await createProofChallenge(req.customer, req.body?.platform)
    return res.json(challenge || { status: 'unavailable' })
  } catch {
    return res.status(503).json({ status: 'unavailable' })
  }
})
router.post('/verify', async (req, res) => {
  try {
    return res.json(await inspectProof(req.customer, req.body))
  } catch {
    return res.status(503).json({ status: 'unavailable' })
  }
})

export default router

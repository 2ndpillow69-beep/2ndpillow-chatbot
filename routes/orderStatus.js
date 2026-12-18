import express from 'express';
import rateLimit from 'express-rate-limit';
import { lookupVerifiedOrderStatus } from '../services/shopify.js';

const router = express.Router();

// Strict rate limit: 5 lookups per hour per IP
const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bahu badhi order requests thai gayi che. 1 kalak pachhi try karo.' }
});

router.post('/', orderLimiter, async (req, res) => {
  const orderNumber = typeof req.body?.orderNumber === 'string' ? req.body.orderNumber.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';

  if (!orderNumber || orderNumber.length > 40) {
    return res.status(400).json({ error: 'Valid order number is required.' });
  }
  if (!email || email.length > 120 || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email address is required.' });
  }

  const result = await lookupVerifiedOrderStatus(orderNumber, email);
  return res.json(result);
});

export default router;

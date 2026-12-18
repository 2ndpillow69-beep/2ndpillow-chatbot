import express from 'express';
import nodemailer from 'nodemailer';

const router = express.Router();

router.post('/', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim() : '';
  const orderNumber = typeof req.body?.orderNumber === 'string' ? req.body.orderNumber.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (!name || name.length > 80) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!contact || contact.length > 120) {
    return res.status(400).json({ error: 'Please enter your email or WhatsApp number.' });
  }
  if (!message || message.length > 1200) {
    return res.status(400).json({ error: 'Please enter a short message (max 1200 characters).' });
  }

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const supportEmail = (process.env.SUPPORT_EMAIL || smtpUser).trim();

  if (!smtpHost || !smtpUser || !smtpPass || !supportEmail) {
    return res.status(503).json({
      error: 'Support email abhi configured nathi. Kripya website na Contact Us page par message karo.'
    });
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass
      }
    });

    await transporter.sendMail({
      from: `"2ndpillow Mitra Bot" <${smtpUser}>`,
      to: supportEmail,
      subject: `2ndpillow Human Handoff Request${orderNumber ? ` (Order ${orderNumber})` : ''}`,
      text: [
        'New customer support request from 2ndpillow AI Chatbot:',
        '',
        `Name: ${name}`,
        `Contact (Email / WhatsApp): ${contact}`,
        `Order Number: ${orderNumber || 'Not provided'}`,
        '',
        'Message:',
        message
      ].join('\n')
    });

    // Do NOT log personal details
    return res.json({
      ok: true,
      message: 'Tamari request amari team ne mokli didhi che. Amari team jaldi thi tamaro sampark karse.'
    });
  } catch {
    return res.status(500).json({
      error: 'Message mokalva ma problem aavyo. Kripya thodi var pachhi try karo.'
    });
  }
});

export default router;

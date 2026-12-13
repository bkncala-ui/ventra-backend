const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');

const router = express.Router();

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
   const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ message: 'An account with that email already exists.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      role: req.body.role === 'entrepreneur' ? 'entrepreneur' : 'student',
    });

    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('Register error:', err.message);
    res.status(500).json({ message: 'Server error during registration.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Logged in successfully.',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ message: 'Server error during login.' });
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
  const genericMessage =
    'If an account uses that email, password reset instructions will be sent shortly.';

  try {
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!email) {
      return res.status(400).json({ message: 'Enter your email address.' });
    }

    if (!process.env.RESEND_API_KEY || !process.env.PASSWORD_RESET_FROM) {
      return res.status(503).json({
        message: 'Password reset email is not configured yet. Please contact VENTRA support.',
      });
    }

    const user = await User.findOne({ email }).select('+passwordResetSentAt');
    if (!user) {
      return res.json({ message: genericMessage });
    }

    const now = new Date();
    if (
      user.passwordResetSentAt &&
      now.getTime() - user.passwordResetSentAt.getTime() < 2 * 60 * 1000
    ) {
      return res.json({ message: genericMessage });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
    const resetUrl = `${process.env.PASSWORD_RESET_URL || 'https://ventra-website.onrender.com'}/#reset-${resetToken}`;

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpires: expiresAt,
          passwordResetSentAt: now,
        },
      }
    );

    try {
      const emailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.PASSWORD_RESET_FROM,
          to: [email],
          subject: 'Reset your VENTRA password',
          text: [
            'We received a request to reset your VENTRA password.',
            '',
            'Use this link within 30 minutes to choose a new password:',
            resetUrl,
            '',
            'If you did not request this, you can ignore this email.',
          ].join('\n'),
        }),
      });

      if (!emailResponse.ok) {
        console.error('Password reset email provider returned status:', emailResponse.status);
        await User.updateOne(
          { _id: user._id, passwordResetTokenHash: tokenHash },
          { $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1, passwordResetSentAt: 1 } }
        );
      }
    } catch (emailError) {
      console.error('Password reset email could not be sent:', emailError.message);
      await User.updateOne(
        { _id: user._id, passwordResetTokenHash: tokenHash },
        { $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1, passwordResetSentAt: 1 } }
      );
    }

    return res.json({ message: genericMessage });
  } catch (err) {
    console.error('Forgot password error:', err.message);
    return res.status(500).json({
      message: 'Password reset could not be requested right now. Please try again later.',
    });
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body;

    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(token) ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      return res.status(400).json({
        message: 'Use a valid reset link and a password with at least 8 characters.',
      });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: { $gt: new Date() },
    }).select('_id');

    if (!user) {
      return res.status(400).json({
        message: 'That password reset link is invalid or has expired. Request a new one.',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const result = await User.updateOne(
      {
        _id: user._id,
        passwordResetTokenHash: tokenHash,
        passwordResetExpires: { $gt: new Date() },
      },
      {
        $set: { password: hashedPassword },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetExpires: 1,
          passwordResetSentAt: 1,
        },
      },
      { runValidators: true }
    );

    if (!result.matchedCount) {
      return res.status(400).json({
        message: 'That password reset link is invalid or has expired. Request a new one.',
      });
    }

    return res.json({ message: 'Password updated. You can now log in.' });
  } catch (err) {
    console.error('Reset password error:', err.message);
    return res.status(500).json({
      message: 'Password could not be updated right now. Please try again later.',
    });
  }
});

// POST /api/auth/redeem-access-code
// Requires an active Ventra account, the existing access code, and the added verification phrase.
router.post('/redeem-access-code', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Sign in to redeem your access code.' });
    }

    const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
    const code = String(req.body.code || '').trim().toUpperCase();
    const pin = String(req.body.pin || '').trim();
    const verification = String(req.body.verification || '').trim().toLowerCase();
    if (!code || !/^\\d{4}$/.test(pin) || verification !== 'vent26') {
      return res.status(400).json({ message: 'Enter the access code, your 4-digit PIN, and the additional verification phrase.' });
    }

    const submittedHash = crypto.createHash('sha256').update('ventra:code:' + code).digest();
    const expectedHash = Buffer.from('4f6ed2b659701a013d6667583b186802449eb3a8fee4d22d9108f955df7742cd', 'hex');
    const submittedPinHash = crypto.createHash('sha256').update('ventra:pin:' + pin).digest();
    const expectedPinHash = Buffer.from('a8827219369837b63f048ecad1fdce5152e662858b1e85abd059600064da3442', 'hex');
    if (
      submittedHash.length !== expectedHash.length ||
      !crypto.timingSafeEqual(submittedHash, expectedHash) ||
      submittedPinHash.length !== expectedPinHash.length ||
      !crypto.timingSafeEqual(submittedPinHash, expectedPinHash)
    ) {
      return res.status(400).json({ message: 'Access code or PIN not recognised.' });
    }

    const user = await User.findByIdAndUpdate(
      decoded.userId,
      { $set: { founderAccess: true } },
      { new: true, runValidators: true }
    ).select('_id founderAccess');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.json({ message: 'Founder access unlocked.', founderAccess: true });
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Your sign-in has expired. Please sign in again.' });
    }
    console.error('Redeem access code error:', err.message);
    return res.status(500).json({ message: 'Access code could not be verified right now.' });
  }
});

// GET /api/auth/me
router.get('/me', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'No authentication token provided.' });
    }

    const token = authHeader.split(' ')[1];

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.userId).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    res.json({
      user,
    });
  } catch (err) {
    console.error('Get user error:', err.message);
    res.status(401).json({ message: 'Invalid or expired token.' });
  }
});

// PUT /api/auth/me/data
router.put('/me/data', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        message: 'No authentication token provided.',
      });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const allowedFields = [
      'onboarding',
      'businessData',
      'learningData',
      'buildData',
      'profitLabData',
      'marketData',
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field];
      }
    }

    const user = await User.findByIdAndUpdate(
      decoded.userId,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({
        message: 'User not found.',
      });
    }

    res.json({
      message: 'VENTRA data saved successfully.',
      user,
    });
  } catch (err) {
    console.error('Save user data error:', err.message);

    if (
      err.name === 'JsonWebTokenError' ||
      err.name === 'TokenExpiredError'
    ) {
      return res.status(401).json({
        message: 'Invalid or expired token.',
      });
    }

    res.status(500).json({
      message: 'Server error while saving VENTRA data.',
    });
  }
});

module.exports = router;

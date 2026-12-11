const express = require('express');

const router = express.Router();

// VENTRA is in demo mode. These endpoints must never create real payments.
router.post('/initialize', (req, res) => {
  res.status(410).json({
    message: 'Checkout is demo-only. No payment was initiated.',
    isDemo: true,
  });
});

router.get('/verify/:reference', (req, res) => {
  res.status(410).json({
    message: 'Live payment verification is disabled. No subscription was activated.',
    isDemo: true,
    isSubscribed: false,
  });
});

module.exports = router;

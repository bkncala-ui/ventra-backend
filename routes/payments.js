const express = require('express');
const User = require('../models/User');

const router = express.Router();

router.post('/initialize', async (req, res) => {
  try {
    const { email, amountInZar = 99 } = req.body;
    const normalizedEmail = (email || '').toLowerCase().trim();
if (!normalizedEmail) {
  return res.status(400).json({ message: 'Email is required.' });
}

let user = await User.findOne({ email: normalizedEmail });
if (!user) {
  user = await User.create({
    name: normalizedEmail.split('@')[0],
    email: normalizedEmail,
    password: `${Date.now()}_ventra_temp`,
    isSubscribed: false,
  });
}    

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: user.email,
        amount: Math.round(amountInZar * 100),
        currency: 'ZAR',
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      return res.status(400).json({ message: data.message || 'Payment failed to start.' });
    }

    user.subscriptionReference = data.data.reference;
    await user.save();

    res.json({
      message: 'Checkout initialized',
      authorization_url: data.data.authorization_url,
      reference: data.data.reference,
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error starting payment.' });
  }
});
router.get('/verify/:reference', async (req, res) => {
  try {
    const { reference } = req.params;

    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        },
      }
    );

    const data = await response.json();

    if (!response.ok || !data.status || data.data.status !== 'success') {
      return res.status(400).json({ message: 'Payment not completed yet.' });
    }

    const customerEmail = data.data.customer.email.toLowerCase().trim();
    const user = await User.findOneAndUpdate(
      { email: customerEmail },
      { isSubscribed: true, subscriptionReference: reference },
      { new: true }
    );

    res.json({
      message: 'Subscription activated!',
      isSubscribed: user ? user.isSubscribed : true,
      reference,
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error verifying payment.' });
  }
});
module.exports = router;
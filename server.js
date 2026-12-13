const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json());
app.use('/api/auth', require('./routes/auth'));
app.use('/api/payments', require('./routes/payments'));
const marketNewsCache = new Map();
function decodeNewsText(value) {
  return String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
function readNewsTag(item, tag) {
  const match = item.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
  return match ? decodeNewsText(match[1]) : '';
}
app.get('/api/market/news', async (req, res) => {
  const query = String(req.query.q || 'fashion clothing retail South Africa')
    .replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const key = query.toLowerCase();
  const cached = marketNewsCache.get(key);
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) {
    return res.json({ items: cached.items, fetchedAt: new Date(cached.at).toISOString(), cached: true });
  }
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) +
    '&hl=en-ZA&gl=ZA&ceid=ZA%3Aen';
  try {
    const response = await fetch(url, { headers: { 'User-Agent': 'VENTRA market news reader/1.0', 'Accept': 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('News provider returned ' + response.status);
    const xml = await response.text();
    const items = Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)).slice(0, 12).map((match) => {
      const block = match[1];
      const source = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i);
      const date = readNewsTag(block, 'pubDate');
      const parsed = date ? new Date(date) : null;
      return {
        title: readNewsTag(block, 'title'),
        link: readNewsTag(block, 'link'),
        source: source ? decodeNewsText(source[1]) : 'Google News',
        published: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : '',
        summary: readNewsTag(block, 'description').slice(0, 300)
      };
    }).filter((item) => item.title && /^https?:\/\//i.test(item.link));
    const at = Date.now();
    marketNewsCache.set(key, { items, at });
    if (marketNewsCache.size > 60) marketNewsCache.delete(marketNewsCache.keys().next().value);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ items, fetchedAt: new Date(at).toISOString(), cached: false });
  } catch (error) {
    if (cached) return res.json({ items: cached.items, fetchedAt: new Date(cached.at).toISOString(), cached: true, stale: true });
    res.status(502).json({ error: 'Live market news is temporarily unavailable.' });
  }
});

app.get('/', (req, res) => {
  res.json({ message: 'VENTRA server is running!' });
});

const PORT = process.env.PORT || 5000;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB Atlas (VENTRA)');
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
  });
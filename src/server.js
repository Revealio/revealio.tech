import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register as registerSecrets } from './api/secrets.js';
import { register as registerPayment } from './api/payment.js';
import { getCsp } from './api/secrets.js';
import { startMonitor } from './payment/monitor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');
const app = express();
const PORT = Number(process.env.PORT) || 3010;

app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  const csp = getCsp();
  if (csp) res.set('Content-Security-Policy', csp);
  next();
});

registerSecrets(app);
registerPayment(app);

app.get('/api/config', (req, res) => {
  const raw = process.env.DONATION_ADDRESS || process.env.PLATFORM_WALLET || '';
  const donationAddress = String(raw).trim().replace(/^["']|["']$/g, '');
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ donationAddress });
});

app.use(express.static(publicDir, {
  maxAge: 0,
  etag: false,
  setHeaders: (res) => {
    res.set('Cache-Control', 'no-store');
  },
}));

// Page reveal: même HTML pour tous /s/:id
app.get('/s/:id', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDir, 'reveal.html'));
});

app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/wiki', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDir, 'wiki.html'));
});

app.listen(PORT, () => {
  startMonitor(15000);
  console.log(`Ephemere http://localhost:${PORT}`);
});

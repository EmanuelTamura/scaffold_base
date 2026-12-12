const express = require('express');
const router = express.Router();
const db = require('../db');
const dns = require('dns').promises;
const os = require('os');
const net = require('net');

// Health Check Endpoint (For Dokploy Health Checks)
router.get('/health', (req, res) => {
  const dbStatus = db.getDbStatus();
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: '1.0.0',
    platform: 'Hamburger Rapid API',
    database: dbStatus
  });
});

// List products
router.get('/products', async (req, res) => {
  try {
    const products = await db.getProducts();
    res.json({
      success: true,
      count: products.length,
      data: products
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Add new product
router.post('/products', async (req, res) => {
  try {
    const { name, category, price, stock, image, description } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ success: false, error: 'Nombre y precio son requeridos.' });
    }
    const product = await db.addProduct({ name, category, price, stock, image, description });
    res.status(201).json({ success: true, message: 'Producto creado exitosamente', data: product });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Delete product
router.delete('/products/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.deleteProduct(id);
    res.json({ success: true, message: `Producto ${id} eliminado.` });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Reset initial products
router.post('/reset', async (req, res) => {
  try {
    await db.resetProducts();
    res.json({ success: true, message: 'Datos demo restablecidos.' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ========================================================
// Hamburger Rapid: catálogo, órdenes y métricas
// ========================================================
router.get('/catalog', (req, res) => {
  res.json({ success: true, data: db.CATALOG });
});

router.get('/orders', async (req, res) => {
  try {
    const { email } = req.query;
    let orders = await db.getOrders();
    if (email) orders = orders.filter((o) => (o.customerEmail || '').toLowerCase() === String(email).toLowerCase());
    res.json({ success: true, count: orders.length, data: orders });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/orders', async (req, res) => {
  try {
    const { customerName, customerEmail, items } = req.body || {};
    if (!customerName || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Cliente e items son requeridos.' });
    }
    const priceById = new Map(db.CATALOG.burgers.map((b) => [b.id, b]));
    const offerByBurger = new Map(db.CATALOG.offers.map((o) => [o.burgerId, o]));
    // El precio se calcula en el servidor: nunca se confía en el cliente
    const clean = items
      .map((i) => {
        const burger = priceById.get(Number(i.burgerId));
        const qty = Math.max(1, Math.min(20, parseInt(i.qty, 10) || 1));
        if (!burger) return null;
        const candidate = offerByBurger.get(burger.id);
        const offer = candidate && candidate.id === i.offerId ? candidate : null;
        const unitPrice = offer
          ? Math.round(burger.price * (100 - offer.discountPct)) / 100
          : burger.price;
        return { burgerId: burger.id, name: burger.name, qty, unitPrice, offerId: offer ? offer.id : undefined };
      })
      .filter(Boolean);
    if (clean.length === 0) {
      return res.status(400).json({ success: false, error: 'Ningún item válido.' });
    }
    const total = Math.round(clean.reduce((s, i) => s + i.qty * i.unitPrice, 0) * 100) / 100;
    const order = await db.addOrder({ customerName, customerEmail, items: clean, total });
    res.status(201).json({ success: true, data: order });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/metrics', async (req, res) => {
  try {
    const [orders, products] = await Promise.all([db.getOrders(), db.getProducts()]);
    const customers = new Map();
    const burgers = new Map();

    for (const o of orders) {
      const key = (o.customerEmail || o.customerName).toLowerCase();
      const c = customers.get(key) || { name: o.customerName, email: o.customerEmail, orders: 0, units: 0, spent: 0, lastOrder: o.createdAt, fav: {} };
      c.orders += 1;
      c.spent += o.total;
      if (o.createdAt > c.lastOrder) c.lastOrder = o.createdAt;
      for (const i of o.items) {
        c.units += i.qty;
        c.fav[i.name] = (c.fav[i.name] || 0) + i.qty;
        const b = burgers.get(i.name) || { name: i.name, units: 0, revenue: 0 };
        b.units += i.qty;
        b.revenue += i.qty * i.unitPrice;
        burgers.set(i.name, b);
      }
      customers.set(key, c);
    }

    const segment = (c) => (c.spent >= 150 ? 'VIP' : c.orders >= 3 ? 'Frecuente' : 'Ocasional');
    const customerList = [...customers.values()]
      .map(({ fav, ...c }) => ({
        ...c,
        spent: Math.round(c.spent * 100) / 100,
        favorite: Object.entries(fav).sort((a, b) => b[1] - a[1])[0]?.[0] || '-',
        segment: segment(c)
      }))
      .sort((a, b) => b.spent - a.spent);

    const revenue = orders.reduce((s, o) => s + o.total, 0);
    res.json({
      success: true,
      data: {
        totals: {
          revenue: Math.round(revenue * 100) / 100,
          orders: orders.length,
          customers: customerList.length,
          avgTicket: orders.length ? Math.round((revenue / orders.length) * 100) / 100 : 0,
          unitsSold: [...burgers.values()].reduce((s, b) => s + b.units, 0),
          products: products.length
        },
        customers: customerList,
        topBurgers: [...burgers.values()]
          .map((b) => ({ ...b, revenue: Math.round(b.revenue * 100) / 100 }))
          .sort((a, b) => b.units - a.units),
        database: db.getDbStatus()
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Helper for socket testing
function checkTcpPort(host, port = 3306, timeout = 300) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeout);
    socket.once('connect', () => {
      socket.destroy();
      resolve({ host, port, open: true });
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve({ host, port, open: false, reason: 'timeout' });
    });
    socket.once('error', (err) => {
      resolve({ host, port, open: false, reason: err.code || err.message });
    });
    socket.connect(port, host);
  });
}

// Diagnostic network endpoint
router.get('/debug-network', async (req, res) => {
  const hostsToTest = [
    process.env.DB_HOST,
    '172.18.0.1',
    '172.17.0.1',
    '127.0.0.1'
  ].filter(Boolean);

  const dnsResults = {};
  for (const host of hostsToTest) {
    try {
      const lookup = await dns.lookup(host);
      dnsResults[host] = { ok: true, ip: lookup.address };
    } catch (err) {
      dnsResults[host] = { ok: false, error: err.message };
    }
  }

  const candidateTargets = ['172.18.0.1', '172.17.0.1'];
  for (let i = 2; i <= 30; i++) {
    candidateTargets.push(`172.18.0.${i}`);
  }

  const portScans = await Promise.all(candidateTargets.map(ip => checkTcpPort(ip, 3306, 250)));
  const open3306 = portScans.filter(p => p.open);

  res.json({
    hostname: os.hostname(),
    interfaces: os.networkInterfaces(),
    environment: {
      DB_HOST: process.env.DB_HOST,
      DB_PORT: process.env.DB_PORT,
      DB_USER: process.env.DB_USER,
      DB_NAME: process.env.DB_NAME,
      HAS_PASSWORD: !!process.env.DB_PASSWORD,
      HAS_DATABASE_URL: !!process.env.DATABASE_URL
    },
    dns_tests: dnsResults,
    open_mysql_ports_found: open3306,
    db_status: db.getDbStatus()
  });
});

module.exports = router;

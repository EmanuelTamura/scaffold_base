const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');
const net = require('net');

// ========================================================
// Catálogo compartido (shared/catalog.json): misma fuente de
// verdad para E-commerce, PWA, Admin y API.
// ========================================================
function loadCatalog() {
  const candidates = [
    path.join(__dirname, '../../shared/catalog.json'),
    path.join(__dirname, '../shared/catalog.json')
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  }
  throw new Error('No se encontró shared/catalog.json');
}

const CATALOG = loadCatalog();

const INITIAL_PRODUCTS = CATALOG.burgers.map((b) => ({
  id: b.id,
  name: b.name,
  category: b.category,
  price: b.price,
  stock: b.stock,
  image: b.image,
  description: b.description
}));

// Clientes demo para métricas de consumo
const DEMO_CUSTOMERS = [
  { name: 'Valentina Ríos', email: 'valentina@demo.hr' },
  { name: 'Mateo Fernández', email: 'mateo@demo.hr' },
  { name: 'Camila Torres', email: 'camila@demo.hr' },
  { name: 'Santiago López', email: 'santiago@demo.hr' },
  { name: 'Lucía Martínez', email: 'lucia@demo.hr' },
  { name: 'Diego Herrera', email: 'diego@demo.hr' },
  { name: 'Isabella Castro', email: 'isabella@demo.hr' },
  { name: 'Tomás Vargas', email: 'tomas@demo.hr' }
];

// PRNG determinista: mismas órdenes demo en cada arranque
function seededRandom(seed) {
  let t = seed;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDemoOrders() {
  const rand = seededRandom(2026);
  const now = Date.now();
  const weights = [9, 7, 6, 4, 3, 3, 2, 1]; // órdenes por cliente
  const orders = [];
  let id = 1;
  DEMO_CUSTOMERS.forEach((c, idx) => {
    for (let n = 0; n < weights[idx]; n++) {
      const lines = 1 + Math.floor(rand() * 3);
      const items = [];
      for (let l = 0; l < lines; l++) {
        const b = CATALOG.burgers[Math.floor(rand() * CATALOG.burgers.length)];
        const qty = 1 + Math.floor(rand() * 2);
        const existing = items.find((i) => i.burgerId === b.id);
        if (existing) existing.qty += qty;
        else items.push({ burgerId: b.id, name: b.name, qty, unitPrice: b.price });
      }
      const total = Math.round(items.reduce((s, i) => s + i.qty * i.unitPrice, 0) * 100) / 100;
      orders.push({
        id: id++,
        customerName: c.name,
        customerEmail: c.email,
        items,
        total,
        status: 'entregada',
        createdAt: new Date(now - Math.floor(rand() * 30 * 24 * 3600 * 1000)).toISOString()
      });
    }
  });
  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

let inMemoryProducts = [...INITIAL_PRODUCTS];
let inMemoryOrders = buildDemoOrders();
let pool = null;
let isConnectedToMySQL = false;
let lastDbError = null;

const PRODUCTS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    stock INT NOT NULL DEFAULT 0,
    image VARCHAR(500),
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`;

const ORDERS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_name VARCHAR(255) NOT NULL,
    customer_email VARCHAR(255),
    items TEXT NOT NULL,
    total DECIMAL(10,2) NOT NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'recibida',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`;

async function insertProducts(conn) {
  for (const p of INITIAL_PRODUCTS) {
    await conn.query(
      'INSERT INTO products (name, category, price, stock, image, description) VALUES (?, ?, ?, ?, ?, ?)',
      [p.name, p.category, p.price, p.stock, p.image, p.description]
    );
  }
}

async function insertDemoOrders(conn) {
  for (const o of buildDemoOrders()) {
    await conn.query(
      'INSERT INTO orders (customer_name, customer_email, items, total, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [o.customerName, o.customerEmail, JSON.stringify(o.items), o.total, o.status, new Date(o.createdAt)]
    );
  }
}

// Crea tablas y siembra datos demo si están vacías
async function prepareSchema(conn) {
  await conn.query(PRODUCTS_TABLE_SQL);
  await conn.query(ORDERS_TABLE_SQL);

  const [products] = await conn.query('SELECT COUNT(*) as count FROM products');
  if (products[0].count === 0) {
    console.log(`🌱 [DB] Sembrando ${INITIAL_PRODUCTS.length} hamburguesas en MySQL...`);
    await insertProducts(conn);
  }
  const [orders] = await conn.query('SELECT COUNT(*) as count FROM orders');
  if (orders[0].count === 0) {
    console.log('🌱 [DB] Sembrando órdenes demo en MySQL...');
    await insertDemoOrders(conn);
  }
}

async function initDB() {
  const databaseUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const host = process.env.DB_HOST || process.env.MYSQL_HOST;
  const user = process.env.DB_USER || process.env.MYSQL_USER || 'root';
  const password = process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || '';
  const database = process.env.DB_NAME || process.env.MYSQL_DATABASE || 'demo';
  const port = parseInt(process.env.DB_PORT || '3306', 10);

  if (!databaseUrl && !host) {
    lastDbError = 'Variables DB_HOST y DATABASE_URL no configuradas en el entorno.';
    console.log(`ℹ️ [DB] ${lastDbError} Operando en modo In-Memory para demostración.`);
    return;
  }

  try {
    if (databaseUrl) {
      console.log('🔄 [DB] Intentando conectar a MySQL vía DATABASE_URL...');
      pool = mysql.createPool(databaseUrl);
    } else {
      console.log(`🔄 [DB] Intentando conectar a MySQL en ${host}:${port} con usuario "${user}" a la BD "${database}"...`);
      pool = mysql.createPool({
        host,
        user,
        password,
        database,
        port,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        connectTimeout: 8000
      });
    }

    const connection = await pool.getConnection();
    console.log(`✅ [DB] Conectado exitosamente a MySQL (${host || 'URL'} - BD: ${database})`);
    await prepareSchema(connection);
    connection.release();
    isConnectedToMySQL = true;
    lastDbError = null;
  } catch (error) {
    console.warn(`⚠️ [DB] Conexión directa falló: ${error.message}. Escaneando red interna...`);
    try {
      const candidates = [];
      for (let i = 2; i <= 30; i++) candidates.push(`172.18.0.${i}`);
      for (let i = 1; i <= 254; i++) candidates.push(`10.0.1.${i}`);
      candidates.push('172.18.0.1', '172.17.0.1');

      const check = (ip) => new Promise((resolve) => {
        const s = new net.Socket();
        s.setTimeout(250);
        s.once('connect', () => { s.destroy(); resolve(ip); });
        s.once('timeout', () => { s.destroy(); resolve(null); });
        s.once('error', () => { resolve(null); });
        s.connect(3306, ip);
      });

      const found = (await Promise.all(candidates.map(check))).filter(Boolean);
      if (found.length > 0) {
        const discoveredIp = found[0];
        console.log(`🎯 [DB Discovery] ¡MySQL encontrado automáticamente en IP ${discoveredIp}! Conectando...`);
        pool = mysql.createPool({
          host: discoveredIp,
          user,
          password,
          database,
          port: 3306,
          waitForConnections: true,
          connectionLimit: 10,
          connectTimeout: 5000
        });
        const conn = await pool.getConnection();
        console.log(`✅ [DB] Conectado exitosamente a MySQL en ${discoveredIp}`);
        await prepareSchema(conn);
        conn.release();
        isConnectedToMySQL = true;
        lastDbError = null;
        return;
      }
    } catch (discoveryErr) {
      console.warn('Error en escaneo de red:', discoveryErr.message);
    }

    lastDbError = error.message;
    console.warn(`⚠️ [DB] No se pudo conectar a MySQL: ${error.message}. Operando en modo In-Memory.`);
    isConnectedToMySQL = false;
  }
}

async function ensureConnection() {
  if (!isConnectedToMySQL && (process.env.DB_HOST || process.env.DATABASE_URL)) {
    await initDB();
  }
}

// ---------------- Productos ----------------
async function getProducts() {
  await ensureConnection();
  if (isConnectedToMySQL && pool) {
    try {
      const [rows] = await pool.query('SELECT * FROM products ORDER BY id ASC');
      return rows.map((r) => ({ ...r, price: Number(r.price) }));
    } catch (err) {
      console.error('Error consultando MySQL, recurriendo a memoria temporal:', err.message);
      lastDbError = err.message;
    }
  }
  return inMemoryProducts;
}

async function addProduct({ name, category, price, stock, image, description }) {
  await ensureConnection();
  if (isConnectedToMySQL && pool) {
    const [result] = await pool.query(
      'INSERT INTO products (name, category, price, stock, image, description) VALUES (?, ?, ?, ?, ?, ?)',
      [name, category || 'General', parseFloat(price) || 0, parseInt(stock, 10) || 0, image || '', description || '']
    );
    return { id: result.insertId, name, category, price: parseFloat(price) || 0, stock: parseInt(stock, 10) || 0, image, description };
  }

  const newProduct = {
    id: Date.now(),
    name,
    category: category || 'General',
    price: parseFloat(price) || 0,
    stock: parseInt(stock, 10) || 0,
    image: image || CATALOG.burgers[0].image,
    description: description || 'Hamburguesa agregada durante la demo en vivo.'
  };
  inMemoryProducts.push(newProduct);
  return newProduct;
}

async function deleteProduct(id) {
  const numId = parseInt(id, 10);
  if (isConnectedToMySQL && pool) {
    await pool.query('DELETE FROM products WHERE id = ?', [numId]);
    return true;
  }
  inMemoryProducts = inMemoryProducts.filter((p) => p.id !== numId);
  return true;
}

async function resetProducts() {
  if (isConnectedToMySQL && pool) {
    await pool.query('TRUNCATE TABLE products');
    await pool.query(ORDERS_TABLE_SQL);
    await pool.query('TRUNCATE TABLE orders');
    await insertProducts(pool);
    await insertDemoOrders(pool);
    return;
  }
  inMemoryProducts = [...INITIAL_PRODUCTS];
  inMemoryOrders = buildDemoOrders();
}

// ---------------- Órdenes ----------------
function mapOrderRow(r) {
  let items = [];
  try { items = typeof r.items === 'string' ? JSON.parse(r.items) : r.items; } catch (_) { items = []; }
  return {
    id: r.id,
    customerName: r.customer_name,
    customerEmail: r.customer_email,
    items,
    total: Number(r.total),
    status: r.status,
    createdAt: new Date(r.created_at).toISOString()
  };
}

async function getOrders() {
  await ensureConnection();
  if (isConnectedToMySQL && pool) {
    try {
      const [rows] = await pool.query('SELECT * FROM orders ORDER BY created_at DESC');
      return rows.map(mapOrderRow);
    } catch (err) {
      console.error('Error consultando órdenes en MySQL, usando memoria:', err.message);
      lastDbError = err.message;
    }
  }
  return inMemoryOrders;
}

async function addOrder({ customerName, customerEmail, items, total, status = 'recibida' }) {
  await ensureConnection();
  const createdAt = new Date().toISOString();
  if (isConnectedToMySQL && pool) {
    const [result] = await pool.query(
      'INSERT INTO orders (customer_name, customer_email, items, total, status) VALUES (?, ?, ?, ?, ?)',
      [customerName, customerEmail || '', JSON.stringify(items), total, status]
    );
    return { id: result.insertId, customerName, customerEmail, items, total, status, createdAt };
  }
  const order = { id: Date.now(), customerName, customerEmail, items, total, status, createdAt };
  inMemoryOrders.unshift(order);
  return order;
}

function getDbStatus() {
  return {
    mode: isConnectedToMySQL ? 'mysql' : 'in-memory',
    connected: isConnectedToMySQL,
    host: process.env.DB_HOST || (process.env.DATABASE_URL ? 'via-database-url' : 'no-configurado'),
    database: process.env.DB_NAME || 'demo',
    user: process.env.DB_USER || 'root',
    error: lastDbError
  };
}

module.exports = {
  initDB,
  getProducts,
  addProduct,
  deleteProduct,
  resetProducts,
  getOrders,
  addOrder,
  getDbStatus,
  CATALOG
};

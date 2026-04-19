const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const DB_PATH = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(DATA_DIR, "alumora.sqlite");
const SESSION_DAYS = 7;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    contact_name TEXT,
    phone TEXT,
    email TEXT,
    city TEXT,
    material_types TEXT,
    status TEXT NOT NULL DEFAULT 'Active',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    badge TEXT,
    image TEXT,
    specs TEXT,
    supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY,
    customer TEXT NOT NULL,
    phone TEXT NOT NULL,
    city TEXT NOT NULL,
    project_type TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'New',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS quote_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Unread',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const statements = {
  adminCount: db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'"),
  userByEmail: db.prepare("SELECT * FROM users WHERE lower(email) = lower(?)"),
  userBySession: db.prepare(`
    SELECT users.id, users.name, users.email, users.role
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > datetime('now')
  `),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  deleteExpiredSessions: db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')"),
};

const productColumns = `
  products.id,
  products.name,
  products.category,
  products.price,
  products.stock,
  products.badge,
  products.image,
  products.specs,
  products.supplier_id AS supplierId,
  suppliers.company_name AS supplierName,
  products.created_at AS createdAt,
  products.updated_at AS updatedAt
`;

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${key}`;
}

function verifyPassword(password, storedHash) {
  const [scheme, salt, key] = String(storedHash || "").split(":");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const incoming = Buffer.from(crypto.scryptSync(password, salt, 64).toString("hex"), "hex");
  const saved = Buffer.from(key, "hex");
  return incoming.length === saved.length && crypto.timingSafeEqual(incoming, saved);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        if (index === -1) return [part, ""];
        return [decodeURIComponent(part.slice(0, index)), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function setSessionCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `alumora_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "alumora_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
}

function getCurrentUser(req) {
  statements.deleteExpiredSessions.run();
  const token = parseCookies(req).alumora_session;
  if (!token) return null;
  return statements.userBySession.get(hashToken(token)) || null;
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)").run(userId, tokenHash, expiresAt);
  setSessionCookie(res, token);
}

function adminExists() {
  return Number(statements.adminCount.get().count) > 0;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, status, message, details = null) {
  sendJson(res, status, { error: message, details });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function requireFields(body, fields) {
  const missing = fields.filter((field) => !String(body[field] || "").trim());
  return missing.length ? missing : null;
}

function cleanString(value) {
  return String(value || "").trim();
}

function cleanNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function cleanInteger(value) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : 0;
}

function getProducts() {
  return db
    .prepare(`
      SELECT ${productColumns}
      FROM products
      LEFT JOIN suppliers ON suppliers.id = products.supplier_id
      ORDER BY products.created_at DESC
    `)
    .all();
}

function getSuppliers() {
  return db.prepare("SELECT * FROM suppliers ORDER BY created_at DESC").all();
}

function getQuotes() {
  const quotes = db.prepare("SELECT * FROM quotes ORDER BY created_at DESC").all();
  const items = db.prepare("SELECT * FROM quote_items ORDER BY id ASC").all();
  return quotes.map((quote) => ({
    id: quote.id,
    customer: quote.customer,
    phone: quote.phone,
    city: quote.city,
    projectType: quote.project_type,
    notes: quote.notes,
    status: quote.status,
    createdAt: quote.created_at,
    updatedAt: quote.updated_at,
    items: items
      .filter((item) => item.quote_id === quote.id)
      .map((item) => ({
        productId: item.product_id,
        name: item.product_name,
        qty: item.qty,
        price: item.unit_price,
      })),
  }));
}

function getMessages() {
  return db
    .prepare(`
      SELECT id, name, phone, email, subject, message, status, created_at AS createdAt, updated_at AS updatedAt
      FROM messages
      ORDER BY created_at DESC
    `)
    .all();
}

function createProduct(body) {
  const missing = requireFields(body, ["name", "category"]);
  if (missing) return { error: `Missing fields: ${missing.join(", ")}` };
  const product = {
    id: makeId("P"),
    name: cleanString(body.name),
    category: cleanString(body.category),
    price: cleanNumber(body.price),
    stock: cleanInteger(body.stock),
    badge: cleanString(body.badge),
    image: cleanString(body.image),
    specs: cleanString(body.specs),
    supplierId: cleanString(body.supplierId) || null,
  };
  db.prepare(`
    INSERT INTO products (id, name, category, price, stock, badge, image, specs, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(product.id, product.name, product.category, product.price, product.stock, product.badge, product.image, product.specs, product.supplierId);
  return { product: db.prepare(`SELECT ${productColumns} FROM products LEFT JOIN suppliers ON suppliers.id = products.supplier_id WHERE products.id = ?`).get(product.id) };
}

function updateProduct(id, body) {
  const existing = db.prepare("SELECT id FROM products WHERE id = ?").get(id);
  if (!existing) return { status: 404, error: "Product not found" };
  const missing = requireFields(body, ["name", "category"]);
  if (missing) return { status: 400, error: `Missing fields: ${missing.join(", ")}` };
  db.prepare(`
    UPDATE products
    SET name = ?, category = ?, price = ?, stock = ?, badge = ?, image = ?, specs = ?, supplier_id = ?, updated_at = ?
    WHERE id = ?
  `).run(
    cleanString(body.name),
    cleanString(body.category),
    cleanNumber(body.price),
    cleanInteger(body.stock),
    cleanString(body.badge),
    cleanString(body.image),
    cleanString(body.specs),
    cleanString(body.supplierId) || null,
    nowIso(),
    id
  );
  return { product: db.prepare(`SELECT ${productColumns} FROM products LEFT JOIN suppliers ON suppliers.id = products.supplier_id WHERE products.id = ?`).get(id) };
}

function createSupplier(body) {
  const missing = requireFields(body, ["companyName"]);
  if (missing) return { error: `Missing fields: ${missing.join(", ")}` };
  const supplier = {
    id: makeId("S"),
    companyName: cleanString(body.companyName),
    contactName: cleanString(body.contactName),
    phone: cleanString(body.phone),
    email: cleanString(body.email),
    city: cleanString(body.city),
    materialTypes: cleanString(body.materialTypes),
    status: cleanString(body.status) || "Active",
    notes: cleanString(body.notes),
  };
  db.prepare(`
    INSERT INTO suppliers (id, company_name, contact_name, phone, email, city, material_types, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(supplier.id, supplier.companyName, supplier.contactName, supplier.phone, supplier.email, supplier.city, supplier.materialTypes, supplier.status, supplier.notes);
  return { supplier: db.prepare("SELECT * FROM suppliers WHERE id = ?").get(supplier.id) };
}

function updateSupplier(id, body) {
  const existing = db.prepare("SELECT id FROM suppliers WHERE id = ?").get(id);
  if (!existing) return { status: 404, error: "Supplier not found" };
  const missing = requireFields(body, ["companyName"]);
  if (missing) return { status: 400, error: `Missing fields: ${missing.join(", ")}` };
  db.prepare(`
    UPDATE suppliers
    SET company_name = ?, contact_name = ?, phone = ?, email = ?, city = ?, material_types = ?, status = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    cleanString(body.companyName),
    cleanString(body.contactName),
    cleanString(body.phone),
    cleanString(body.email),
    cleanString(body.city),
    cleanString(body.materialTypes),
    cleanString(body.status) || "Active",
    cleanString(body.notes),
    nowIso(),
    id
  );
  return { supplier: db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id) };
}

function createQuote(body) {
  const missing = requireFields(body, ["customer", "phone", "city", "projectType"]);
  if (missing) return { status: 400, error: `Missing fields: ${missing.join(", ")}` };
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { status: 400, error: "Add at least one product to request a quote" };
  }

  const productLookup = db.prepare("SELECT id, name, price FROM products WHERE id = ?");
  const quoteItems = [];
  for (const item of body.items) {
    const product = productLookup.get(cleanString(item.productId));
    if (!product) return { status: 400, error: "One of the selected products no longer exists" };
    quoteItems.push({
      productId: product.id,
      name: product.name,
      qty: Math.max(1, cleanInteger(item.qty)),
      price: cleanNumber(product.price),
    });
  }

  const quoteId = makeId("Q");
  try {
    db.exec("BEGIN");
    db.prepare(`
      INSERT INTO quotes (id, customer, phone, city, project_type, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      quoteId,
      cleanString(body.customer),
      cleanString(body.phone),
      cleanString(body.city),
      cleanString(body.projectType),
      cleanString(body.notes)
    );

    const insertItem = db.prepare(`
      INSERT INTO quote_items (quote_id, product_id, product_name, qty, unit_price)
      VALUES (?, ?, ?, ?, ?)
    `);
    quoteItems.forEach((item) => {
      insertItem.run(quoteId, item.productId, item.name, item.qty, item.price);
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { quote: getQuotes().find((quote) => quote.id === quoteId) };
}

function createMessage(body) {
  const missing = requireFields(body, ["name", "phone", "subject", "message"]);
  if (missing) return { status: 400, error: `Missing fields: ${missing.join(", ")}` };
  const id = makeId("M");
  db.prepare(`
    INSERT INTO messages (id, name, phone, email, subject, message)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, cleanString(body.name), cleanString(body.phone), cleanString(body.email), cleanString(body.subject), cleanString(body.message));
  return { message: getMessages().find((message) => message.id === id) };
}

async function handleApi(req, res, pathname) {
  const method = req.method;
  const user = getCurrentUser(req);

  if (method === "GET" && pathname === "/api/catalog") {
    sendJson(res, 200, { products: getProducts() });
    return;
  }

  if (method === "GET" && pathname === "/api/auth/status") {
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user,
      needsSetup: !adminExists(),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/setup") {
    if (adminExists()) {
      sendError(res, 409, "Admin account already exists");
      return;
    }
    const body = await readBody(req);
    const missing = requireFields(body, ["name", "email", "password"]);
    if (missing) {
      sendError(res, 400, `Missing fields: ${missing.join(", ")}`);
      return;
    }
    if (String(body.password).length < 8) {
      sendError(res, 400, "Password must be at least 8 characters");
      return;
    }
    const result = db
      .prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')")
      .run(cleanString(body.name), cleanString(body.email).toLowerCase(), hashPassword(String(body.password)));
    createSession(res, Number(result.lastInsertRowid));
    sendJson(res, 201, {
      user: db.prepare("SELECT id, name, email, role FROM users WHERE id = ?").get(Number(result.lastInsertRowid)),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await readBody(req);
    const missing = requireFields(body, ["email", "password"]);
    if (missing) {
      sendError(res, 400, `Missing fields: ${missing.join(", ")}`);
      return;
    }
    const foundUser = statements.userByEmail.get(cleanString(body.email));
    if (!foundUser || !verifyPassword(String(body.password), foundUser.password_hash)) {
      sendError(res, 401, "Incorrect email or password");
      return;
    }
    createSession(res, foundUser.id);
    sendJson(res, 200, {
      user: {
        id: foundUser.id,
        name: foundUser.name,
        email: foundUser.email,
        role: foundUser.role,
      },
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    const token = parseCookies(req).alumora_session;
    if (token) statements.deleteSession.run(hashToken(token));
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === "POST" && pathname === "/api/quotes") {
    const result = createQuote(await readBody(req));
    if (result.error) sendError(res, result.status || 400, result.error);
    else sendJson(res, 201, result);
    return;
  }

  if (method === "POST" && pathname === "/api/messages") {
    const result = createMessage(await readBody(req));
    if (result.error) sendError(res, result.status || 400, result.error);
    else sendJson(res, 201, result);
    return;
  }

  if (pathname.startsWith("/api/admin") && !user) {
    sendError(res, 401, "Authentication required");
    return;
  }

  if (method === "GET" && pathname === "/api/admin/stats") {
    const quotes = getQuotes();
    const quoteValue = quotes.reduce(
      (sum, quote) => sum + quote.items.reduce((itemSum, item) => itemSum + Number(item.qty) * Number(item.price), 0),
      0
    );
    sendJson(res, 200, {
      products: Number(db.prepare("SELECT COUNT(*) AS count FROM products").get().count),
      suppliers: Number(db.prepare("SELECT COUNT(*) AS count FROM suppliers").get().count),
      stock: Number(db.prepare("SELECT COALESCE(SUM(stock), 0) AS count FROM products").get().count),
      openQuotes: quotes.filter((quote) => quote.status !== "Done").length,
      unreadMessages: Number(db.prepare("SELECT COUNT(*) AS count FROM messages WHERE status = 'Unread'").get().count),
      quoteValue,
      latestQuotes: quotes.slice(0, 5),
    });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/products") {
    sendJson(res, 200, { products: getProducts() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/products") {
    const result = createProduct(await readBody(req));
    if (result.error) sendError(res, 400, result.error);
    else sendJson(res, 201, result);
    return;
  }

  const productMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (productMatch && method === "PUT") {
    const result = updateProduct(productMatch[1], await readBody(req));
    if (result.error) sendError(res, result.status || 400, result.error);
    else sendJson(res, 200, result);
    return;
  }
  if (productMatch && method === "DELETE") {
    db.prepare("DELETE FROM products WHERE id = ?").run(productMatch[1]);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/suppliers") {
    sendJson(res, 200, { suppliers: getSuppliers() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/suppliers") {
    const result = createSupplier(await readBody(req));
    if (result.error) sendError(res, 400, result.error);
    else sendJson(res, 201, result);
    return;
  }

  const supplierMatch = pathname.match(/^\/api\/admin\/suppliers\/([^/]+)$/);
  if (supplierMatch && method === "PUT") {
    const result = updateSupplier(supplierMatch[1], await readBody(req));
    if (result.error) sendError(res, result.status || 400, result.error);
    else sendJson(res, 200, result);
    return;
  }
  if (supplierMatch && method === "DELETE") {
    db.prepare("DELETE FROM suppliers WHERE id = ?").run(supplierMatch[1]);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/quotes") {
    sendJson(res, 200, { quotes: getQuotes() });
    return;
  }

  const quoteMatch = pathname.match(/^\/api\/admin\/quotes\/([^/]+)$/);
  if (quoteMatch && method === "PATCH") {
    const body = await readBody(req);
    db.prepare("UPDATE quotes SET status = ?, updated_at = ? WHERE id = ?").run(cleanString(body.status) || "New", nowIso(), quoteMatch[1]);
    sendJson(res, 200, { quote: getQuotes().find((quote) => quote.id === quoteMatch[1]) });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/messages") {
    sendJson(res, 200, { messages: getMessages() });
    return;
  }

  const messageMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/);
  if (messageMatch && method === "PATCH") {
    const body = await readBody(req);
    db.prepare("UPDATE messages SET status = ?, updated_at = ? WHERE id = ?").run(cleanString(body.status) || "Unread", nowIso(), messageMatch[1]);
    sendJson(res, 200, { message: getMessages().find((message) => message.id === messageMatch[1]) });
    return;
  }
  if (messageMatch && method === "DELETE") {
    db.prepare("DELETE FROM messages WHERE id = ?").run(messageMatch[1]);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendError(res, 404, "API route not found");
}

function serveStatic(req, res, pathname) {
  const filePath = pathname === "/" ? "/index.html" : pathname;
  const decoded = decodeURIComponent(filePath);
  const absolute = path.normalize(path.join(ROOT, decoded));
  if (!absolute.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(absolute, (error, stats) => {
    if (error || !stats.isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const extension = path.extname(absolute).toLowerCase();
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
    };
    res.writeHead(200, { "Content-Type": contentTypes[extension] || "application/octet-stream" });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(absolute).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      serveStatic(req, res, url.pathname);
      return;
    }
    sendError(res, 405, "Method not allowed");
  } catch (error) {
    console.error(error);
    sendError(res, 500, "Server error");
  }
});

server.listen(PORT, () => {
  console.log(`Alumora running at http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);
});

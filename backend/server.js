const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express"), cors = require("cors"), bcrypt = require("bcryptjs"), jwt = require("jsonwebtoken");
const db = require("./db");
process.on("unhandledRejection", e => console.error("Unhandled error:", e));
process.on("uncaughtException", e => console.error("Uncaught error:", e));
if (!process.env.JWT_SECRET) { process.env.JWT_SECRET = require("crypto").randomBytes(32).toString("hex"); console.warn("JWT_SECRET not set: using a temporary one (logins reset when the server restarts)."); }
const app = express();
app.set("trust proxy", 1); // behind Render/Railway, so each visitor has their own IP for rate limiting
app.use(cors(), express.json());
app.use((req, res, next) => { res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" }); next(); });
const hits = new Map(); // simple brute-force protection on login/register
app.use("/api/auth", (req, res, next) => { const now = Date.now(), a = (hits.get(req.ip) || []).filter(t => now - t < 60000); if (a.length >= 20) return res.status(429).json({ error: "Too many attempts. Wait a minute and try again." }); a.push(now); hits.set(req.ip, a); next(); });
const TODAY = c => `(${c} AT TIME ZONE 'Africa/Nairobi')::date = (now() AT TIME ZONE 'Africa/Nairobi')::date`;
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: process.env.NODE_ENV === "production" ? "Server error" : "Server error: " + e.message }); });

// ---------- Auth ----------
const sign = u => jwt.sign({ id: u.id, bid: u.business_id, role: u.role }, process.env.JWT_SECRET, { expiresIn: "8h" });
function auth(req, res, next) {
  try { req.user = jwt.verify((req.headers.authorization || "").replace("Bearer ", ""), process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: "Please log in" }); }
}
const adminOnly = (req, res, next) => req.user.role === "admin" ? next() : res.status(403).json({ error: "Only the shop owner can do this" });
app.post("/api/auth/register", wrap(async (req, res) => {
  const { business, name, email, password } = req.body;
  if (!business || !email || !password || password.length < 8) return res.status(400).json({ error: "Business, email and a password of 8+ characters are required" });
  if ((await db.query("SELECT 1 FROM users WHERE email=$1", [email])).rows[0]) return res.status(409).json({ error: "Email already registered" });
  const b = await db.query("INSERT INTO businesses(name) VALUES($1) RETURNING id", [business]);
  const hash = await bcrypt.hash(password, 10);
  try {
    const u = await db.query("INSERT INTO users(business_id,name,email,password_hash) VALUES($1,$2,$3,$4) RETURNING id,business_id,role", [b.rows[0].id, name, email, hash]);
    res.json({ token: sign(u.rows[0]) });
  } catch { res.status(409).json({ error: "Email already registered" }); }
}));
app.post("/api/auth/login", wrap(async (req, res) => {
  const r = await db.query("SELECT * FROM users WHERE email=$1", [req.body.email]);
  const u = r.rows[0];
  if (!u || !(await bcrypt.compare(req.body.password || "", u.password_hash))) return res.status(401).json({ error: "Wrong email or password" });
  res.json({ token: sign(u) });
}));

// ---------- Products, stock, alerts ----------
app.get("/api/products", auth, wrap(async (req, res) => res.json((await db.query("SELECT * FROM products WHERE business_id=$1 AND active ORDER BY name", [req.user.bid])).rows)));
app.post("/api/products", auth, adminOnly, wrap(async (req, res) => {
  const { name, price, cost = 0, qty = 0, min_qty = 5, barcode = null } = req.body;
  if (!name || !(Number(price) > 0)) return res.status(400).json({ error: "Name and a price above zero are required" });
  res.json((await db.query("INSERT INTO products(business_id,name,price,cost,qty,min_qty,barcode) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.bid, name, price, cost || 0, qty || 0, min_qty || 5, barcode || null])).rows[0]);
}));
app.post("/api/products/:id/restock", auth, adminOnly, wrap(async (req, res) => {
  const n = parseInt(req.body.qty, 10);
  if (!(n > 0)) return res.status(400).json({ error: "Quantity must be above zero" });
  const r = await db.query("UPDATE products SET qty=qty+$1 WHERE id=$2 AND business_id=$3 RETURNING *", [n, req.params.id, req.user.bid]);
  if (!r.rows[0]) return res.status(404).json({ error: "Product not found" });
  await db.query("INSERT INTO stock_movements(product_id,change,reason) VALUES($1,$2,'restock')", [req.params.id, n]);
  res.json(r.rows[0]);
}));
app.get("/api/alerts/low-stock", auth, wrap(async (req, res) =>
  res.json((await db.query("SELECT * FROM products WHERE business_id=$1 AND active AND qty<=min_qty ORDER BY qty", [req.user.bid])).rows)));

// ---------- Sales (atomic: sale + items + stock in one transaction) ----------
app.post("/api/sales", auth, wrap(async (req, res) => {
  const { items, payment_method = "cash", customer_id = null } = req.body;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Add at least one item" });
  if (!["cash", "mpesa"].includes(payment_method)) return res.status(400).json({ error: "Choose cash or M-Pesa" });
  if (customer_id && !(await db.query("SELECT 1 FROM customers WHERE id=$1 AND business_id=$2", [customer_id, req.user.bid])).rows[0]) return res.status(400).json({ error: "Customer not found" });
  try {
    const out = await db.tx(async c => {
      let total = 0; const lines = [];
      for (const it of items) {
        const qty = parseInt(it.qty, 10);
        const p = (await c.query("SELECT * FROM products WHERE id=$1 AND business_id=$2 FOR UPDATE", [it.product_id, req.user.bid])).rows[0];
        if (!p) throw Object.assign(new Error("Product not found"), { code: 400 });
        if (!(qty >= 1) || p.qty < qty) throw Object.assign(new Error(`Only ${p.qty} of ${p.name} in stock`), { code: 400 });
        await c.query("UPDATE products SET qty=qty-$1 WHERE id=$2", [qty, p.id]);
        await c.query("INSERT INTO stock_movements(product_id,change,reason) VALUES($1,$2,'sale')", [p.id, -qty]);
        total += Number(p.price) * qty; lines.push({ product_id: p.id, name: p.name, qty, unit_price: Number(p.price), unit_cost: Number(p.cost || 0) });
      }
      const paid = payment_method === "cash";
      const s = (await c.query("INSERT INTO sales(business_id,customer_id,total,payment_method,paid) VALUES($1,$2,$3,$4,$5) RETURNING *", [req.user.bid, customer_id, total, payment_method, paid])).rows[0];
      for (const l of lines) await c.query("INSERT INTO sale_items(sale_id,product_id,qty,unit_price,unit_cost) VALUES($1,$2,$3,$4,$5)", [s.id, l.product_id, l.qty, l.unit_price, l.unit_cost]);
      return { s, lines, total, paid };
    });
    res.json({ receipt: { number: "R" + String(out.s.id).padStart(5, "0"), date: out.s.created_at, lines: out.lines, total: out.total, payment_method, paid: out.paid }, sale: out.s });
  } catch (e) { if (e.code === 400) return res.status(400).json({ error: e.message }); throw e; }
}));
app.get("/api/sales", auth, wrap(async (req, res) => res.json((await db.query(
  "SELECT s.id,s.total,s.payment_method,s.paid,s.voided,s.created_at,c.name AS customer FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.business_id=$1 ORDER BY s.id DESC LIMIT 100", [req.user.bid])).rows)));

// ---------- Account, team, product editing, voids ----------
app.get("/api/me", auth, wrap(async (req, res) => res.json((await db.query("SELECT u.name,u.email,u.role,b.name AS business FROM users u JOIN businesses b ON b.id=u.business_id WHERE u.id=$1", [req.user.id])).rows[0] || {})));
app.post("/api/auth/password", auth, wrap(async (req, res) => {
  const { current, next } = req.body;
  if (!next || next.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters" });
  const u = (await db.query("SELECT * FROM users WHERE id=$1", [req.user.id])).rows[0];
  if (!u || !(await bcrypt.compare(current || "", u.password_hash))) return res.status(400).json({ error: "Current password is wrong" });
  await db.query("UPDATE users SET password_hash=$1 WHERE id=$2", [await bcrypt.hash(next, 10), u.id]);
  res.json({ ok: true });
}));
app.get("/api/staff", auth, adminOnly, wrap(async (req, res) => res.json((await db.query("SELECT id,name,email,role FROM users WHERE business_id=$1 ORDER BY id", [req.user.bid])).rows)));
app.post("/api/staff", auth, adminOnly, wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 8) return res.status(400).json({ error: "Name, email and a password of 8+ characters are required" });
  if ((await db.query("SELECT 1 FROM users WHERE email=$1", [email])).rows[0]) return res.status(409).json({ error: "That email is already used" });
  res.json((await db.query("INSERT INTO users(business_id,name,email,password_hash,role) VALUES($1,$2,$3,$4,'cashier') RETURNING id,name,email,role", [req.user.bid, name, email, await bcrypt.hash(password, 10)])).rows[0]);
}));
app.delete("/api/staff/:id", auth, adminOnly, wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: "You can't remove yourself" });
  await db.query("DELETE FROM users WHERE id=$1 AND business_id=$2 AND role<>'admin'", [req.params.id, req.user.bid]); res.json({ ok: true });
}));
app.put("/api/products/:id", auth, adminOnly, wrap(async (req, res) => {
  const b = req.body, add = parseInt(b.add_qty, 10) || 0, n = v => (v === "" || v === undefined ? null : v);
  const r = await db.query("UPDATE products SET name=COALESCE($1,name),price=COALESCE($2,price),cost=COALESCE($3,cost),min_qty=COALESCE($4,min_qty),barcode=$5,qty=GREATEST(qty+$6,0) WHERE id=$7 AND business_id=$8 AND active RETURNING *",
    [n(b.name), n(b.price), n(b.cost), n(b.min_qty), b.barcode || null, add, req.params.id, req.user.bid]);
  if (!r.rows[0]) return res.status(404).json({ error: "Product not found" });
  if (add) await db.query("INSERT INTO stock_movements(product_id,change,reason) VALUES($1,$2,'adjustment')", [req.params.id, add]);
  res.json(r.rows[0]);
}));
app.delete("/api/products/:id", auth, adminOnly, wrap(async (req, res) => { await db.query("UPDATE products SET active=false WHERE id=$1 AND business_id=$2", [req.params.id, req.user.bid]); res.json({ ok: true }); }));
app.post("/api/sales/:id/void", auth, adminOnly, wrap(async (req, res) => {
  try {
    await db.tx(async c => {
      const s = (await c.query("SELECT * FROM sales WHERE id=$1 AND business_id=$2 FOR UPDATE", [req.params.id, req.user.bid])).rows[0];
      if (!s) throw Object.assign(new Error("Sale not found"), { code: 404 });
      if (s.voided) throw Object.assign(new Error("This sale is already voided"), { code: 400 });
      for (const it of (await c.query("SELECT * FROM sale_items WHERE sale_id=$1", [s.id])).rows) {
        await c.query("UPDATE products SET qty=qty+$1 WHERE id=$2", [it.qty, it.product_id]);
        await c.query("INSERT INTO stock_movements(product_id,change,reason) VALUES($1,$2,'void')", [it.product_id, it.qty]);
      }
      await c.query("UPDATE sales SET voided=true, paid=false WHERE id=$1", [s.id]);
    });
    res.json({ ok: true });
  } catch (e) { if (e.code === 400 || e.code === 404) return res.status(e.code).json({ error: e.message }); throw e; }
}));
app.get("/api/reports/top", auth, adminOnly, wrap(async (req, res) => res.json((await db.query(
  "SELECT p.name, SUM(si.qty)::int AS units, SUM(si.qty*si.unit_price) AS revenue FROM sale_items si JOIN sales s ON s.id=si.sale_id JOIN products p ON p.id=si.product_id WHERE s.business_id=$1 AND s.paid GROUP BY p.name ORDER BY units DESC LIMIT 5", [req.user.bid])).rows)));

// ---------- Reports & dashboard ----------
app.get("/api/reports/sales", auth, adminOnly, wrap(async (req, res) => {
  const unit = { daily: "day", weekly: "week", monthly: "month" }[req.query.period] || "day";
  const r = await db.query(`SELECT date_trunc('${unit}', created_at) AS period, COUNT(*)::int AS sales, SUM(total) AS revenue
    FROM sales WHERE business_id=$1 AND paid GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, [req.user.bid]);
  res.json(r.rows);
}));
app.get("/api/dashboard", auth, adminOnly, wrap(async (req, res) => {
  const b = req.user.bid;
  const [t, cg, ex, low, un] = await Promise.all([
    db.query(`SELECT COALESCE(SUM(total),0) AS revenue, COUNT(*)::int AS sales FROM sales WHERE business_id=$1 AND paid AND ${TODAY("created_at")}`, [b]),
    db.query(`SELECT COALESCE(SUM(si.qty*si.unit_cost),0) AS cogs FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.business_id=$1 AND s.paid AND ${TODAY("s.created_at")}`, [b]),
    db.query(`SELECT COALESCE(SUM(amount),0) AS x FROM expenses WHERE business_id=$1 AND ${TODAY("created_at")}`, [b]),
    db.query("SELECT COUNT(*)::int AS n FROM products WHERE business_id=$1 AND active AND qty<=min_qty", [b]),
    db.query("SELECT COUNT(*)::int AS n FROM mpesa_transactions WHERE business_id=$1 AND status='success' AND NOT matched", [b])]);
  const cnt = (await db.query("SELECT (SELECT COUNT(*) FROM products WHERE business_id=$1 AND active)::int AS p, (SELECT COUNT(*) FROM sales WHERE business_id=$1)::int AS s", [b])).rows[0];
  const revenue = Number(t.rows[0].revenue), expenses = Number(ex.rows[0].x);
  res.json({ setup: { products: cnt.p, sales: cnt.s }, today: { revenue, sales: t.rows[0].sales }, expenses, profit: revenue - Number(cg.rows[0].cogs) - expenses, low_stock: low.rows[0].n, unmatched_mpesa: un.rows[0].n });
}));
app.get("/api/expenses", auth, adminOnly, wrap(async (req, res) => res.json((await db.query("SELECT * FROM expenses WHERE business_id=$1 ORDER BY id DESC LIMIT 100", [req.user.bid])).rows)));
app.post("/api/expenses", auth, adminOnly, wrap(async (req, res) => {
  const { title, amount, category = "General" } = req.body;
  if (!title || !(Number(amount) > 0)) return res.status(400).json({ error: "Enter what it was for and an amount above zero" });
  res.json((await db.query("INSERT INTO expenses(business_id,title,amount,category) VALUES($1,$2,$3,$4) RETURNING *", [req.user.bid, title, amount, category])).rows[0]);
}));

// ---------- Customers & suppliers ----------
for (const t of ["customers", "suppliers"]) {
  app.get(`/api/${t}`, auth, wrap(async (req, res) => res.json((await db.query(`SELECT * FROM ${t} WHERE business_id=$1 ORDER BY name`, [req.user.bid])).rows)));
  app.post(`/api/${t}`, auth, wrap(async (req, res) =>
    res.json((await db.query(`INSERT INTO ${t}(business_id,name,phone) VALUES($1,$2,$3) RETURNING *`, [req.user.bid, req.body.name, req.body.phone])).rows[0])));
}

// ---------- M-Pesa (Daraja) ----------
const DARAJA = process.env.DARAJA_ENV === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
const DEMO = !process.env.DARAJA_KEY; // no keys = demo mode (payments are simulated)
const norm = p => { p = String(p || "").replace(/\D/g, ""); return p.startsWith("0") ? "254" + p.slice(1) : p; };
async function darajaToken() {
  const basic = Buffer.from(`${process.env.DARAJA_KEY}:${process.env.DARAJA_SECRET}`).toString("base64");
  const r = await fetch(`${DARAJA}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${basic}` } });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error("Safaricom rejected the consumer key or secret");
  return d.access_token;
}
// Settles a pending payment. Used by the real callback and by the demo simulator.
async function settle(checkoutId, code, amount, receipt) {
  const t = (await db.query("SELECT * FROM mpesa_transactions WHERE checkout_request_id=$1 AND status='pending'", [checkoutId])).rows[0];
  if (!t) return null; // unknown or already settled: ignore duplicates
  if (code !== 0) { await db.query("UPDATE mpesa_transactions SET status='failed' WHERE id=$1", [t.id]); return t; }
  const ok = Number(amount) >= Number(t.amount);
  await db.query("UPDATE mpesa_transactions SET status='success', mpesa_receipt=$1, matched=$2 WHERE id=$3", [receipt, ok, t.id]);
  if (ok && t.sale_id) await db.query("UPDATE sales SET paid=true WHERE id=$1", [t.sale_id]);
  return t;
}
app.post("/api/mpesa/stkpush", auth, wrap(async (req, res) => {
  const phone = norm(req.body.phone);
  if (!/^2547\d{8}$|^2541\d{8}$/.test(phone)) return res.status(400).json({ error: "Enter a valid Safaricom number, e.g. 0712345678" });
  const sale = (await db.query("SELECT * FROM sales WHERE id=$1 AND business_id=$2", [req.body.sale_id, req.user.bid])).rows[0];
  if (!sale) return res.status(404).json({ error: "Sale not found" });
  const save = id => db.query("INSERT INTO mpesa_transactions(business_id,sale_id,phone,amount,checkout_request_id) VALUES($1,$2,$3,$4,$5)", [req.user.bid, sale.id, phone, sale.total, id]);
  if (DEMO) { await save("demo_" + Math.random().toString(36).slice(2, 12)); return res.json({ demo: true, message: "Demo mode: payment is pending. Open M-Pesa and tap Simulate payment." }); }
  try {
    const ts = new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
    const pw = Buffer.from(process.env.DARAJA_SHORTCODE + process.env.DARAJA_PASSKEY + ts).toString("base64");
    const r = await fetch(`${DARAJA}/mpesa/stkpush/v1/processrequest`, {
      method: "POST", headers: { Authorization: `Bearer ${await darajaToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ BusinessShortCode: process.env.DARAJA_SHORTCODE, Password: pw, Timestamp: ts, TransactionType: "CustomerPayBillOnline",
        Amount: Math.ceil(sale.total), PartyA: phone, PartyB: process.env.DARAJA_SHORTCODE, PhoneNumber: phone,
        CallBackURL: process.env.DARAJA_CALLBACK_URL, AccountReference: "R" + sale.id, TransactionDesc: "Shop payment" }) });
    const d = await r.json();
    console.log("Daraja response:", JSON.stringify(d));
    if (!d.CheckoutRequestID) return res.status(502).json({ error: d.errorMessage || d.ResponseDescription || "M-Pesa request failed" });
    await save(d.CheckoutRequestID);
    res.json({ message: "Payment request sent to " + phone });
  } catch (e) { console.error("Daraja error:", e.message); res.status(502).json({ error: e.message }); }
}));
// Public: Safaricom calls this after the customer pays or cancels
app.post("/api/mpesa/callback", wrap(async (req, res) => {
  if (process.env.CALLBACK_KEY && req.query.key !== process.env.CALLBACK_KEY) return res.status(403).json({ error: "Forbidden" });
  const cb = req.body?.Body?.stkCallback;
  if (cb) {
    const m = Object.fromEntries((cb.CallbackMetadata?.Item || []).map(i => [i.Name, i.Value]));
    await settle(cb.CheckoutRequestID, cb.ResultCode, m.Amount, m.MpesaReceiptNumber);
  }
  res.json({ ResultCode: 0, ResultDesc: "Accepted" });
}));
// Demo helper: completes a pending payment without Safaricom. Disable with ALLOW_SIMULATION=false.
app.post("/api/mpesa/:id/simulate", auth, wrap(async (req, res) => {
  if (process.env.ALLOW_SIMULATION === "false") return res.status(403).json({ error: "Simulation is disabled" });
  const t = (await db.query("SELECT * FROM mpesa_transactions WHERE id=$1 AND business_id=$2", [req.params.id, req.user.bid])).rows[0];
  if (!t) return res.status(404).json({ error: "Payment not found" });
  await settle(t.checkout_request_id, 0, t.amount, "SIM" + Math.random().toString(36).slice(2, 9).toUpperCase());
  res.json({ ok: true });
}));
app.get("/api/mpesa/transactions", auth, wrap(async (req, res) =>
  res.json((await db.query("SELECT * FROM mpesa_transactions WHERE business_id=$1 ORDER BY created_at DESC LIMIT 100", [req.user.bid])).rows)));
app.post("/api/mpesa/:id/match", auth, wrap(async (req, res) => {
  const r = await db.query("UPDATE mpesa_transactions SET matched=true WHERE id=$1 AND business_id=$2 AND status='success' RETURNING *", [req.params.id, req.user.bid]);
  if (r.rows[0]?.sale_id) await db.query("UPDATE sales SET paid=true WHERE id=$1", [r.rows[0].sale_id]);
  res.json(r.rows[0] || {});
}));

// ---------- Demo data ----------
app.post("/api/demo/seed", auth, adminOnly, wrap(async (req, res) => {
  const items = [["Maize flour 2kg", 190, 40, 15], ["Cooking oil 1L", 320, 9, 12], ["Sugar 1kg", 170, 30, 15], ["Milk 500ml", 65, 6, 10], ["Bread", 70, 25, 10], ["Rice 2kg", 350, 18, 8]];
  for (const [n, p, q, m] of items) await db.query("INSERT INTO products(business_id,name,price,cost,qty,min_qty) VALUES($1,$2,$3,$4,$5,$6)", [req.user.bid, n, p, Math.round(p * 0.75), q, m]);
  res.json({ added: items.length });
}));

// Serve the built React app from the same server, so one command runs everything
const dist = path.join(__dirname, "..", "frontend", "dist");
if (require("fs").existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (req, res) => req.path.startsWith("/api") ? res.status(404).json({ error: "Not found" }) : res.sendFile(path.join(dist, "index.html")));
}
db.ready.then(() => app.listen(process.env.PORT || 4000, () => console.log(`Duka POS running at http://localhost:${process.env.PORT || 4000}  [${db.label}, ${DEMO ? "M-Pesa demo mode" : "Daraja " + (process.env.DARAJA_ENV || "sandbox")}]`)))
  .catch(e => { console.error("Could not start the database:", e.message); process.exit(1); });

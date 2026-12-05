import { useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";
import { api, token, KES } from "./api.js";

function Auth({ onDone }) {
  const [reg, setReg] = useState(false), [f, setF] = useState({}), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const go = async () => { setBusy(true); setErr(""); try { const d = await api(reg ? "/auth/register" : "/auth/login", f); token.set(d.token); onDone(); } catch (e) { setErr(e.message); } setBusy(false); };
  return (<div className="authwrap"><div className="hero2"><h1>Duka <span style={{ color: "#f5a524" }}>POS</span></h1><p>Run your shop from one screen.</p>
    <ul><li>🧾 Sales and receipts in seconds</li><li>📦 Stock tracking with low-stock alerts</li><li>📱 M-Pesa payments, reconciled automatically</li><li>📊 Daily, weekly and monthly reports</li></ul></div>
    <div className="auth"><h2>{reg ? "Create your shop" : "Welcome back"}</h2><p className="sub">{reg ? "Free to try. Takes a minute." : "Log in to your shop"}</p>
      <div className="card">
        {reg && <><input placeholder="Business name" onChange={set("business")} /><input placeholder="Your name" onChange={set("name")} /></>}
        <input type="email" placeholder="Email" onChange={set("email")} /><input type="password" placeholder="Password (8+ characters)" onChange={set("password")} onKeyDown={e => e.key === "Enter" && go()} />
        {err && <div className="err" role="alert">{err}</div>}
        <button className="p" disabled={busy} onClick={go}>{busy ? "Please wait…" : reg ? "Create account" : "Log in"}</button>
        <button className="link" onClick={() => { setReg(!reg); setErr(""); }}>{reg ? "I already have an account" : "Register a new shop"}</button>
      </div></div></div>);
}

function Dashboard({ go }) {
  const [top, setTop] = useState([]), [d, setD] = useState(null), [low, setLow] = useState([]), [period, setPeriod] = useState("daily"), [rows, setRows] = useState([]);
  const cv = useRef(), chart = useRef();
  useEffect(() => { api("/dashboard").then(setD); api("/alerts/low-stock").then(setLow); api("/reports/top").then(setTop); }, []);
  useEffect(() => { api("/reports/sales?period=" + period).then(setRows); }, [period]);
  useEffect(() => {
    chart.current?.destroy(); const r = [...rows].reverse();
    chart.current = new Chart(cv.current, { type: "bar", data: { labels: r.map(x => new Date(x.period).toLocaleDateString("en-KE", { day: "numeric", month: "short" })), datasets: [{ data: r.map(x => +x.revenue), backgroundColor: "#0b8a4a", borderRadius: 6 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: v => "KES " + v } } } } });
    return () => chart.current?.destroy();
  }, [rows]);
  const K = (ic, lab, v, cls = "") => <div className={"card kpi " + cls}><div className="ic">{ic}</div><div><div className="lab">{lab}</div><div className="big">{v}</div></div></div>;
  return (<><h2>Today's business</h2><p className="sub">Only paid sales are counted. M-Pesa counts once payment is confirmed.</p>
    {low.length > 0 && <div className="alert" role="alert">⚠️ <b>Low stock:</b> {low.map(p => `${p.name} (${p.qty} left)`).join(", ")}</div>}
    <div className="grid k" style={{ marginBottom: 14 }}>{K("💰", `Sales today (${d?.today.sales ?? 0})`, KES(d?.today.revenue), "hero")}{K("📈", "Profit today", KES(d?.profit))}{K("🧮", "Expenses today", KES(d?.expenses))}{K("📦", "Low stock · M-Pesa review", `${d?.low_stock ?? 0} · ${d?.unmatched_mpesa ?? 0}`)}</div>
    <div className="card"><div className="row" style={{ marginBottom: 8, justifyContent: "space-between" }}><h3 style={{ flex: 3 }}>Sales report</h3>
      <div className="seg" style={{ flex: "0 0 auto" }}>{["daily", "weekly", "monthly"].map(p => <button key={p} className={period === p ? "on" : ""} onClick={() => setPeriod(p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}</div></div>
      {!rows.length && <div className="empty">No paid sales yet. Record a sale and it will appear here.</div>}<div className="cv" style={{ display: rows.length ? "block" : "none" }}><canvas ref={cv} /></div></div>
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", marginTop: 14 }}>
      <div className="card"><h3>🏆 Top sellers</h3>{!top.length ? <div className="empty">Sell something to see your best products.</div> : top.map(t => <div className="line" key={t.name}><span>{t.name}</span><span><b>{t.units}</b> sold · {KES(t.revenue)}</span></div>)}</div>
      {d && (d.setup.products === 0 || d.setup.sales === 0) && <div className="card"><h3>🚀 Get started</h3>
        {[[d.setup.products > 0, "Add your products", "stock"], [d.setup.sales > 0, "Make your first sale", "sell"], [false, "Record an expense (optional)", "exp"]].map(([ok, t, v]) => <div className="line" key={t}><span>{ok ? "✅" : "⬜"} {t}</span>{!ok && <button className="s" onClick={() => go(v)}>Go</button>}</div>)}</div>}</div></>);
}

function Receipt({ rc, onClose, biz }) {
  return (<div className="modal" onClick={onClose}><div className="card" onClick={e => e.stopPropagation()}>
    <div className="receipt">{`${(biz || "DUKA POS").toUpperCase()}\nReceipt ${rc.number}\n${new Date(rc.date).toLocaleString("en-KE")}\n------------------------\n${rc.lines.map(l => `${l.qty} x ${l.name}\n     ${KES(l.qty * l.unit_price)}`).join("\n")}\n------------------------\nTOTAL  ${KES(rc.total)}\nPaid by ${rc.payment_method}${rc.paid ? "" : " (awaiting payment)"}\n\nAsante! Karibu tena.`}</div>
    <div className="row noprint" style={{ marginTop: 12 }}><a className="g" style={{ textDecoration: "none", textAlign: "center", color: "inherit" }} target="_blank" rel="noreferrer" href={"https://wa.me/?text=" + encodeURIComponent(`Receipt ${rc.number} from ${biz || "Duka POS"}. Total ${KES(rc.total)} (${rc.payment_method}). Asante!`)}>💬 WhatsApp</a><button className="g" onClick={() => window.print()}>🖨️ Print</button><button className="p" onClick={onClose}>Done</button></div></div></div>);
}

function Sell({ toast, me }) {
  const [ps, setPs] = useState([]), [cust, setCust] = useState([]), [q, setQ] = useState(""), [cart, setCart] = useState([]), [pay, setPay] = useState("cash"), [cid, setCid] = useState(""), [phone, setPhone] = useState(""), [rc, setRc] = useState(null), [busy, setBusy] = useState(false);
  const load = () => api("/products").then(setPs);
  useEffect(() => { load(); api("/customers").then(setCust); }, []);
  const inCart = id => cart.find(i => i.id === id)?.qty || 0;
  const bump = (p, d) => {
    const n = inCart(p.id) + d; if (n > p.qty) return toast(`Only ${p.qty} of ${p.name} in stock`, "err");
    setCart(n <= 0 ? cart.filter(i => i.id !== p.id) : cart.some(i => i.id === p.id) ? cart.map(i => i.id === p.id ? { ...i, qty: n } : i) : [...cart, { id: p.id, name: p.name, price: +p.price, qty: n }]);
  };
  const total = cart.reduce((a, i) => a + i.price * i.qty, 0);
  const submit = async () => {
    if (pay === "mpesa" && !phone) return toast("Enter the customer's phone number", "err");
    setBusy(true);
    try {
      const d = await api("/sales", { items: cart.map(i => ({ product_id: i.id, qty: i.qty })), payment_method: pay, customer_id: cid || null });
      setRc(d.receipt); setCart([]); load();
      if (pay === "mpesa") { try { toast((await api("/mpesa/stkpush", { sale_id: d.sale.id, phone })).message); } catch (e) { toast(e.message + ". The sale is saved as unpaid.", "err"); } }
      else toast("Sale recorded ✓");
    } catch (e) { toast(e.message, "err"); }
    setBusy(false);
  };
  const shown = ps.filter(p => p.name.toLowerCase().includes(q.toLowerCase()));
  return (<><h2>New sale</h2><p className="sub">Tap a product to add it to the cart.</p>
    <div className="grid pos"><div className="card"><input placeholder="🔍 Search or scan a barcode, then press Enter" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && q) { const p = ps.find(x => x.barcode && x.barcode === q.trim()) || (shown.length === 1 && shown[0]); if (p && p.qty > 0) { bump(p, 1); setQ(""); } else toast(p ? "Out of stock" : "No matching product", "err"); } }} />
      {!ps.length ? <div className="empty">No products yet. Add some under Inventory.</div> :
        <div className="tiles">{shown.map(p => <button key={p.id} className="tile" disabled={p.qty < 1} onClick={() => bump(p, 1)}>{inCart(p.id) > 0 && <span className="in">{inCart(p.id)}</span>}<b>{p.name}</b><span className="lab">{KES(p.price)} · {p.qty < 1 ? "Out of stock" : p.qty + " left"}</span></button>)}</div>}</div>
      <div className="card"><h3>Cart</h3>
        {!cart.length && <div className="empty">Cart is empty</div>}
        {cart.map(i => <div className="line" key={i.id}><div><b>{i.name}</b><div className="lab">{KES(i.price)}</div></div><div className="qty"><button onClick={() => bump({ id: i.id, name: i.name, qty: ps.find(p => p.id === i.id).qty }, -1)}>−</button><b>{i.qty}</b><button onClick={() => bump(ps.find(p => p.id === i.id), 1)}>+</button></div></div>)}
        <div className="line"><b>Total</b><span className="big">{KES(total)}</span></div>
        <div className="grid" style={{ marginTop: 10 }}>
          <select value={cid} onChange={e => setCid(e.target.value)} aria-label="Customer"><option value="">Walk-in customer</option>{cust.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <div className="seg"><button className={pay === "cash" ? "on" : ""} onClick={() => setPay("cash")}>💵 Cash</button><button className={pay === "mpesa" ? "on" : ""} onClick={() => setPay("mpesa")}>📱 M-Pesa</button></div>
          {pay === "mpesa" && <input placeholder="Phone e.g. 0712345678" value={phone} onChange={e => setPhone(e.target.value)} />}
          <button className="p" disabled={!cart.length || busy} onClick={submit}>{busy ? "Processing…" : `Charge ${KES(total)}`}</button></div></div></div>
    {rc && <Receipt rc={rc} biz={me?.business} onClose={() => setRc(null)} />}</>);
}

function Stock({ toast, admin }) {
  const empty = { name: "", price: "", cost: "", barcode: "", qty: "", min_qty: "" };
  const [ps, setPs] = useState(null), [q, setQ] = useState(""), [n, setN] = useState(empty), [ed, setEd] = useState(null);
  const load = () => api("/products").then(setPs); useEffect(() => { load(); }, []);
  const add = async () => { try { await api("/products", n); setN(empty); toast("Product added ✓"); load(); } catch (e) { toast(e.message, "err"); } };
  const save = async () => { try { await api("/products/" + ed.id, { ...ed, add_qty: ed.add_qty || 0 }, "PUT"); setEd(null); toast("Saved ✓"); load(); } catch (e) { toast(e.message, "err"); } };
  const archive = async () => { if (!confirm(`Remove ${ed.name} from your shop? Past sales are kept.`)) return; await api("/products/" + ed.id, null, "DELETE"); setEd(null); toast("Product removed"); load(); };
  const seed = async () => { await api("/demo/seed", {}); toast("Sample products added ✓"); load(); };
  const inp = (k, ph) => <input placeholder={ph} value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value })} />;
  const fld = (k, lab, t = "text") => <label className="lab">{lab}<input type={t} value={ed[k] ?? ""} onChange={e => setEd({ ...ed, [k]: e.target.value })} /></label>;
  const list = (ps || []).filter(p => (p.name + (p.barcode || "")).toLowerCase().includes(q.toLowerCase()));
  return (<><h2>Inventory</h2><p className="sub">Items at or below their minimum level are flagged for reorder.</p>
    {admin && <div className="card" style={{ marginBottom: 14 }}><div className="row">{inp("name", "Product name")}{inp("price", "Selling price")}{inp("cost", "Cost price")}{inp("barcode", "Barcode (optional)")}{inp("qty", "Opening stock")}{inp("min_qty", "Minimum level")}<button className="p" disabled={!n.name || !n.price} onClick={add}>Add product</button></div></div>}
    <div className="card tbl"><input placeholder="🔍 Search inventory" value={q} onChange={e => setQ(e.target.value)} style={{ marginBottom: 8 }} />
      {ps && !ps.length ? <div className="empty">Your inventory is empty.<br /><br />{admin ? <button className="p" onClick={seed}>Load sample products</button> : "Ask the shop owner to add products."}</div> :
        <table><thead><tr><th>Product</th><th>Price</th><th>Stock level</th><th>Status</th><th></th></tr></thead><tbody>
          {list.map(p => { const l = p.qty <= p.min_qty; return <tr key={p.id}><td><b>{p.name}</b>{p.barcode && <div className="lab">{p.barcode}</div>}</td><td>{KES(p.price)}</td><td><div className={"bar" + (l ? " low" : "")}><i style={{ width: Math.min(100, p.qty / Math.max(p.min_qty * 3, 1) * 100) + "%" }} /></div><span className="lab">{p.qty} (min {p.min_qty})</span></td>
            <td><span className={"pill" + (l ? " w" : "")}>{l ? "Reorder" : "In stock"}</span></td><td>{admin && <button className="s" onClick={() => setEd({ ...p, add_qty: "" })}>Edit</button>}</td></tr>; })}</tbody></table>}</div>
    {ed && <div className="modal" onClick={() => setEd(null)}><div className="card" onClick={e => e.stopPropagation()}><h3>Edit product</h3><div className="grid">
      {fld("name", "Name")}{fld("price", "Selling price", "number")}{fld("cost", "Cost price", "number")}{fld("barcode", "Barcode")}{fld("min_qty", "Minimum level", "number")}
      <label className="lab">Add or remove stock (now {ed.qty}). Use a minus to remove.<input type="number" value={ed.add_qty} placeholder="e.g. 20 or -3" onChange={e => setEd({ ...ed, add_qty: e.target.value })} /></label>
      <div className="row"><button className="g" onClick={archive}>🗑️ Remove</button><button className="p" onClick={save}>Save</button></div></div></div></div>}</>);
}

function Mpesa({ toast }) {
  const [t, setT] = useState(null); const load = () => api("/mpesa/transactions").then(setT);
  useEffect(() => { load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, []);
  const sim = async id => { await api(`/mpesa/${id}/simulate`, {}); toast("Payment confirmed ✓"); load(); };
  const match = async id => { await api(`/mpesa/${id}/match`, {}); load(); };
  const st = x => x.matched ? ["", "Matched"] : x.status === "failed" ? ["b", "Failed"] : x.status === "pending" ? ["w", "Waiting"] : ["w", "Needs review"];
  return (<><h2>M-Pesa payments</h2><p className="sub">Updates every few seconds. Confirmed payments match their sale automatically.</p>
    <div className="card tbl">{t && !t.length ? <div className="empty">No M-Pesa payments yet. Make a sale with M-Pesa to see it here.</div> :
      <table><thead><tr><th>Receipt</th><th>Phone</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>
        {(t || []).map(x => { const [c, l] = st(x); return <tr key={x.id}><td>{x.mpesa_receipt || "—"}</td><td>{x.phone}</td><td>{KES(x.amount)}</td><td><span className={"pill " + c}>{l}</span></td>
          <td>{x.status === "pending" && <button className="s" onClick={() => sim(x.id)}>Simulate payment</button>}{x.status === "success" && !x.matched && <button className="s" onClick={() => match(x.id)}>Mark matched</button>}</td></tr>; })}</tbody></table>}</div>
    <p className="lab" style={{ marginTop: 10 }}>“Simulate payment” is a demo tool that stands in for Safaricom's confirmation.</p></>);
}

function People({ toast }) {
  const [kind, setKind] = useState("customers"), [rows, setRows] = useState([]), [f, setF] = useState({ name: "", phone: "" });
  const load = () => api("/" + kind).then(setRows); useEffect(() => { load(); }, [kind]);
  const add = async () => { await api("/" + kind, f); setF({ name: "", phone: "" }); toast("Saved ✓"); load(); };
  return (<><h2>Contacts</h2><p className="sub">Customers for sales, suppliers for restocking.</p>
    <div className="seg" style={{ marginBottom: 14 }}>{["customers", "suppliers"].map(k => <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}</div>
    <div className="card" style={{ marginBottom: 14 }}><div className="row"><input placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /><input placeholder="Phone" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /><button className="p" disabled={!f.name} onClick={add}>Add</button></div></div>
    <div className="card tbl">{!rows.length ? <div className="empty">Nothing here yet.</div> : <table><thead><tr><th>Name</th><th>Phone</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td>{r.name}</td><td>{r.phone}</td></tr>)}</tbody></table>}</div></>);
}

function History({ toast, admin }) {
  const [rows, setRows] = useState(null); const load = () => api("/sales").then(setRows); useEffect(() => { load(); }, []);
  const csv = () => {
    const t = "Receipt,Date,Customer,Method,Status,Total\n" + rows.map(r => ["R" + String(r.id).padStart(5, "0"), new Date(r.created_at).toLocaleString("en-KE"), r.customer || "Walk-in", r.payment_method, r.voided ? "Voided" : r.paid ? "Paid" : "Unpaid", r.total].map(v => `"${v}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: "text/csv" })); a.download = "sales.csv"; a.click();
  };
  const voidSale = async r => { if (!confirm(`Void receipt R${String(r.id).padStart(5, "0")}? The items go back into stock.`)) return; try { await api(`/sales/${r.id}/void`, {}); toast("Sale voided ✓"); load(); } catch (e) { toast(e.message, "err"); } };
  return (<><h2>Sales history</h2><p className="sub">Your last 100 sales.</p>
    <div className="card tbl">{rows && !rows.length ? <div className="empty">No sales yet.</div> : <>
      <div style={{ textAlign: "right", marginBottom: 8 }}><button className="g" disabled={!rows} onClick={csv}>⬇️ Export CSV</button></div>
      <table><thead><tr><th>Receipt</th><th>Date</th><th>Customer</th><th>Method</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>
        {(rows || []).map(r => <tr key={r.id}><td>R{String(r.id).padStart(5, "0")}</td><td>{new Date(r.created_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" })}</td><td>{r.customer || "Walk-in"}</td><td>{r.payment_method === "mpesa" ? "M-Pesa" : "Cash"}</td><td>{KES(r.total)}</td>
          <td><span className={"pill" + (r.voided ? " b" : r.paid ? "" : " w")}>{r.voided ? "Voided" : r.paid ? "Paid" : "Unpaid"}</span></td><td>{admin && !r.voided && <button className="s" onClick={() => voidSale(r)}>Void</button>}</td></tr>)}</tbody></table></>}</div></>);
}

function Expenses({ toast }) {
  const [rows, setRows] = useState(null), [f, setF] = useState({ title: "", amount: "", category: "Rent" });
  const load = () => api("/expenses").then(setRows); useEffect(() => { load(); }, []);
  const add = async () => { try { await api("/expenses", f); setF({ ...f, title: "", amount: "" }); toast("Expense saved ✓"); load(); } catch (e) { toast(e.message, "err"); } };
  return (<><h2>Expenses</h2><p className="sub">Record rent, transport, salaries and more. Profit on the dashboard subtracts these.</p>
    <div className="card" style={{ marginBottom: 14 }}><div className="row"><input placeholder="What was it for?" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /><input type="number" placeholder="Amount (KES)" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} />
      <select value={f.category} onChange={e => setF({ ...f, category: e.target.value })} aria-label="Category">{["Rent", "Stock purchase", "Transport", "Salaries", "Utilities", "Other"].map(c => <option key={c}>{c}</option>)}</select><button className="p" disabled={!f.title || !f.amount} onClick={add}>Add expense</button></div></div>
    <div className="card tbl">{rows && !rows.length ? <div className="empty">No expenses recorded yet.</div> : <table><thead><tr><th>Date</th><th>Item</th><th>Category</th><th>Amount</th></tr></thead><tbody>
      {(rows || []).map(r => <tr key={r.id}><td>{new Date(r.created_at).toLocaleDateString("en-KE", { dateStyle: "medium" })}</td><td>{r.title}</td><td><span className="pill">{r.category}</span></td><td>{KES(r.amount)}</td></tr>)}</tbody></table>}</div></>);
}

function Settings({ toast, admin, me }) {
  const [pw, setPw] = useState({ current: "", next: "" }), [staff, setStaff] = useState([]), [f, setF] = useState({ name: "", email: "", password: "" });
  const load = () => admin && api("/staff").then(setStaff); useEffect(() => { load(); }, []);
  const change = async () => { try { await api("/auth/password", pw); setPw({ current: "", next: "" }); toast("Password changed ✓"); } catch (e) { toast(e.message, "err"); } };
  const addStaff = async () => { try { await api("/staff", f); setF({ name: "", email: "", password: "" }); toast("Cashier added ✓"); load(); } catch (e) { toast(e.message, "err"); } };
  const remove = async u => { if (confirm(`Remove ${u.name}? They will no longer be able to log in.`)) { await api("/staff/" + u.id, null, "DELETE"); toast("Removed"); load(); } };
  return (<><h2>Settings</h2><p className="sub">{me ? `${me.business} · signed in as ${me.name} (${me.role === "admin" ? "owner" : "cashier"})` : ""}</p>
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
      <div className="card"><h3>🔑 Change password</h3><div className="grid"><input type="password" placeholder="Current password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} /><input type="password" placeholder="New password (8+ characters)" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} /><button className="p" disabled={!pw.current || !pw.next} onClick={change}>Update password</button></div></div>
      {admin && <div className="card"><h3>👥 Your team</h3><p className="lab">Cashiers can sell and view stock. They can't see profit, expenses or change prices.</p>
        {staff.map(u => <div className="line" key={u.id}><span>{u.name} <span className="lab">{u.email}</span></span>{u.role === "admin" ? <span className="pill">Owner</span> : <button className="s" onClick={() => remove(u)}>Remove</button>}</div>)}
        <div className="grid" style={{ marginTop: 10 }}><input placeholder="Cashier name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /><input type="email" placeholder="Email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /><input type="password" placeholder="Password (8+ characters)" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /><button className="p" disabled={!f.name || !f.email || !f.password} onClick={addStaff}>Add cashier</button></div></div>}
    </div></>);
}

const VIEWS = { dash: ["📊", "Dashboard", Dashboard], sell: ["🛒", "New sale", Sell], stock: ["📦", "Inventory", Stock], hist: ["🧾", "Sales", History], exp: ["🧮", "Expenses", Expenses], mpesa: ["📱", "M-Pesa", Mpesa], people: ["👥", "Contacts", People], team: ["⚙️", "Settings", Settings] };
const ADMIN_ONLY = ["dash", "exp"];
const payload = () => { try { return JSON.parse(atob(token.get().split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return {}; } };
export default function App() {
  const [authed, setAuthed] = useState(!!token.get() && !!payload().role), [toasts, setToasts] = useState([]), [me, setMe] = useState(null);
  const admin = payload().role === "admin";
  const [v, setV] = useState(admin ? "dash" : "sell");
  useEffect(() => { if (authed) api("/me").then(setMe).catch(() => {}); }, [authed]);
  const toast = (m, type = "") => { const id = Math.random(); setToasts(t => [...t, { id, m, type }]); setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500); };
  if (!authed) return <Auth onDone={() => { setAuthed(true); setV(payload().role === "admin" ? "dash" : "sell"); }} />;
  const View = VIEWS[v][2];
  return (<><nav className="side noprint" aria-label="Main"><h1>Duka <span>POS</span></h1>{me && <div className="lab" style={{ margin: "-18px 8px 14px", color: "#9fc4b0" }}>{me.business}</div>}
    {Object.entries(VIEWS).filter(([k]) => admin || !ADMIN_ONLY.includes(k)).map(([k, [ic, label]]) => <button key={k} className={v === k ? "on" : ""} onClick={() => setV(k)}>{ic} {label}</button>)}
    <button onClick={() => { token.clear(); setAuthed(false); }}>🚪 Log out</button></nav>
    <main><View key={v} toast={toast} admin={admin} me={me} go={setV} /></main>
    <div className="toasts noprint" role="status">{toasts.map(t => <div key={t.id} className={"toast " + t.type}>{t.m}</div>)}</div></>);
}

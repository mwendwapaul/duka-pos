# Duka POS

A web-based point-of-sale and business management system for small shops, supermarkets, pharmacies, salons and restaurants in Kenya.

**Live demo:** _add your link_ | **Screenshots:** _add images to /docs_

## Features
- Secure registration and login (bcrypt, JWT, login rate limiting)
- Tap-to-sell POS with cart, customers, cash or M-Pesa, printable receipts and WhatsApp sharing
- Inventory with cost and selling price, stock-level bars and automatic low-stock alerts
- Expenses and daily profit (sales minus cost of goods minus expenses)
- Daily, weekly and monthly sales reports (Chart.js) and sales history with CSV export
- Customers and suppliers
- M-Pesa (Safaricom Daraja STK Push) with callback reconciliation, plus a demo mode with a payment simulator
- Owner and cashier accounts: cashiers can sell and view stock but not see profit, expenses or change prices
- Edit or remove products, adjust stock, barcode scanner support (type or scan, then Enter)
- Void a sale and the items return to stock
- Top sellers, first-run checklist, change password, sign-out when a session expires
- Installable on a phone (Add to Home screen), dark mode, mobile-friendly layout

## Run it (2 commands, nothing else to install except Node.js 18+)
```
npm run setup
npm start
```
Open http://localhost:4000. No database install and no `.env` needed: the app creates its own PostgreSQL-compatible database (PGlite) in `backend/data` and its tables on first start. M-Pesa runs in demo mode until you add Daraja keys.

## Settings (all optional, in `backend/.env`, see `.env.example`)
- `DATABASE_URL`: use a hosted PostgreSQL (Neon, Supabase). Tables are created automatically.
- `JWT_SECRET`: set a long random value in production so logins survive restarts.
- `DARAJA_*`, `DARAJA_CALLBACK_URL`, `CALLBACK_KEY`: real Daraja sandbox requests. Put `?key=YOUR_CALLBACK_KEY` on the callback URL and set the same `CALLBACK_KEY`, so only requests with the key are accepted.
- `ALLOW_SIMULATION=false`: turns off the demo payment simulator.

## Engineering decisions
- Sales, items and stock changes run in one database transaction with row locks, so stock never drifts.
- Every query is scoped by the `business_id` in the login token, so shops never see each other's data.
- M-Pesa sales stay unpaid until a confirmed payment covers the total. Duplicate callbacks are ignored.
- One server serves both the API and the React app, so there are no CORS or proxy settings to get wrong.

## Deploy (one service)
1. Create a free PostgreSQL on Neon and copy its connection string.
2. Push this repo to GitHub. On Render or Railway create a web service: build `npm run setup`, start `npm start`.
3. Set `DATABASE_URL` and `JWT_SECRET`. Free hosts erase local files on restart, so a hosted `DATABASE_URL` is what keeps your data.
4. Optional: add Daraja keys and set the callback URL to `https://YOUR-SITE/api/mpesa/callback?key=YOUR_CALLBACK_KEY`.

## Not included yet
PDF receipts, password reset by email, automated tests, and verifying callbacks with Safaricom's status query before real money is handled.

# Elite Vogue Salon

Billing, customers, WhatsApp reminders and online booking for Elite Vogue Unisex Salon & Academy Lounge, Pollachi. Built by Niyosoft Technologies.

One backend and one database serve two front ends:

| Folder | What it is | Who uses it |
| --- | --- | --- |
| `api` | Cloudflare Worker (Hono) with a D1 database, R2 for photos, and a 15-minute cron for WhatsApp messages | Both apps |
| `apps/counter` | Counter app: bills, customers, appointments, services, staff, stock, reports, WhatsApp outbox, settings | Salon owner and staff, on the shop laptop and PC |
| `apps/site` | Public website: price list, stylists, booking (pay at the salon), booking page with cancel | Customers |

A booking made on the website appears on the counter's Today screen at once; a bill made at the counter starts that customer's reminder.

## Run the demo on your computer

Needs Node 20 or later.

```bash
npm install
npm run db:reset        # creates the local database with 113 services and demo data
npm run dev:api         # http://localhost:8787
npm run dev:counter     # http://localhost:5173  (counter app)
npm run dev:site        # http://localhost:5174  (website)
npm test                # end-to-end API checks, with dev:api running
```

`npm run db:reset` wipes the local database and reseeds it. Demo dates are relative to today, so run it on the morning of a demo.

## Decisions built in

- Bills go to the customer on WhatsApp. Nothing is printed.
- No online payment. Customers pay at the salon (cash, UPI or card), so there are no refunds.
- No logins inside the app. In production the counter app sits behind Cloudflare Access so only the salon's devices reach it.
- Discounts have no cap. Any bill with a discount, a changed price, a later edit or a void is highlighted in bill history, and edits keep the old values.
- Every service is bookable online. Durations default to 30 minutes and reminders to 25 days until set per service with the owner (Services screen, bulk edit).
- Messages are in English, only to customers who agreed, and timed reminders wait for quiet hours (9 AM to 8 PM).
- GST is off, with a switch and GSTIN field in Settings.
- Retail stock uses demo products until the real list arrives.

## WhatsApp

`WHATSAPP_MODE = "mock"` (in `api/wrangler.toml`) keeps every message in the counter's WhatsApp screen instead of sending it. To go live:

1. Onboard 80726 23080 to the WhatsApp Cloud API with coexistence, so the Business app keeps working.
2. Get these English utility templates approved, body variables in this order:
   - `ev_opt_in`: name
   - `ev_bill`: name, bill number, date, items, total, payment mode
   - `ev_booking_confirmed`: name, when, stylist, services, cancel link
   - `ev_appointment_reminder`: name, when, stylist, cancel link
   - `ev_service_due`: name, days, service
3. `wrangler secret put WHATSAPP_TOKEN` and `wrangler secret put WHATSAPP_PHONE_ID`, then set `WHATSAPP_MODE = "live"`.

## Deploy (Cloudflare)

1. `wrangler d1 create elitevogue`, put the id in `api/wrangler.toml`, then `wrangler d1 migrations apply elitevogue --remote`.
2. `wrangler r2 bucket create elitevogue-media`.
3. Seed the services only: run `node api/scripts/build-seed.mjs`, remove the demo customers, bills and messages from `api/seed.sql`, then `wrangler d1 execute elitevogue --remote --file=api/seed.sql`.
4. Set `ALLOWED_ORIGINS` and `SITE_URL` in `api/wrangler.toml` to the real addresses, then `npm run deploy -w api` (`wrangler deploy`).
5. Build the apps with `VITE_API_BASE` set to the API address and publish `apps/site/dist` to `elitevogue.in` and `apps/counter/dist` to `counter.elitevogue.in` on Cloudflare Pages.
6. Put `counter.elitevogue.in` and the API's non-public routes (`/api/*` except `/api/public/*` and `/media/*`) behind Cloudflare Access, allowing only the owner's email.

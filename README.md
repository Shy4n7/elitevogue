# Elite Vogue Salon

Billing, customers, WhatsApp reminders and online booking for Elite Vogue Unisex Salon & Academy Lounge, Pollachi. Built by Niyosoft Technologies.

One backend and one database serve two front ends:

| Folder | What it is | Who uses it |
| --- | --- | --- |
| `api` | Cloudflare Worker (Hono) with a D1 database, R2 for photos, and a 15-minute cron for WhatsApp messages | Both apps |
| `apps/counter` | Counter app: bills, customers, appointments, services, staff, stock, reports, WhatsApp outbox, settings | Salon owner and staff, on the salon PC (runs locally, keeps working offline) |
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
npm run test:counter    # checks for the local counter's offline queue
```

`npm run db:reset` wipes the local database and reseeds it. Demo dates are relative to today, so run it on the morning of a demo.

## Decisions built in

- Bills go to the customer on WhatsApp. Nothing is printed.
- No online payment. Customers pay at the salon (cash, UPI or card), so there are no refunds.
- No logins inside the app. The counter runs on the salon PC, and the counter API only answers calls carrying the counter key, which only that PC has.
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

## Counter on the salon PC

The counter is not on the website. `apps/counter/local/server.mjs` serves it at http://localhost:5180 on the salon PC only and passes its calls to the live API with the counter key.

When the internet drops, every screen shows the last copy opened on that PC, and bills, new customers, bookings, booking status, customer edits and stock changes wait in a queue on the PC. They are sent in order when the internet is back, with the time they were really made, and a change sent twice is applied once. Settings, services, staff and products need the internet. A change the API refuses (a slot that was taken meanwhile) is listed at the top of the counter for staff to redo. Offline bills get their bill number and go out on WhatsApp when they sync.

Set up once on the salon PC (needs Node 20 or later):

```bash
npm install
npm run build -w apps/counter
copy apps\counter\local\config.example.json apps\counter\local\config.json   # then paste the counter key into it
```

Then double-click `apps/counter/local/Elite Vogue Counter.bat` (pin a shortcut to the desktop) and keep its window open. To change the key: `npx wrangler secret put COUNTER_KEY` in `api`, and paste the same value into `config.json`.

To have it open by itself when the PC starts, double-click `apps/counter/local/Start with Windows.bat` once. To stop that, delete "Elite Vogue Counter" from the Startup folder (Win+R, `shell:startup`).

While it is open and online, the counter saves a full copy of the salon's data once a day in `apps/counter/local/data/backups/` (one file per day, the last 30 kept). The Day close screen shows the date of the latest copy.

## Deploy (Cloudflare)

One Worker named `elitevogue` serves the website at `/`, the API at `/api/` and photos at `/media/`. The D1 database `elitevogue-in` (Asia-Pacific, near the salon) already exists and its id is in `api/wrangler.toml`. The first database, `elitevogue` in US East, was copied into it on 20 Dec 2026 and is no longer used; it can be deleted in the Cloudflare dashboard once you are happy. Stylist photos are stored in D1, so R2 is not needed.

First time:

```bash
npx wrangler login               # opens the browser once
npm run deploy                   # builds the website, applies migrations, deploys the Worker
npx wrangler secret put COUNTER_KEY   # in api: the key the salon PC's counter uses (run once)
npm run db:seed:remote -w api    # loads the 113 services and demo data (run once only)
```

After that, every update is just `npm run deploy`. The live address is https://elitevogue.shyanpaul7.workers.dev. Updating the counter means `git pull` and `npm run build -w apps/counter` on the salon PC.

### Bot check on the booking form (Turnstile)

Bookings are limited to 8 tries a minute per address and 3 upcoming website bookings per mobile number. To add Cloudflare's bot check as well:

1. Cloudflare dashboard, Turnstile, Add widget. Mode: Managed. Hostnames: `elitevogue.shyanpaul7.workers.dev` (and `elitevogue.in` once it is in use).
2. Put the site key in `TURNSTILE_SITE_KEY` in `api/wrangler.toml`. If the address changes, add it to `TURNSTILE_HOSTNAMES` too.
3. In `api`: `npx wrangler secret put TURNSTILE_SECRET` and paste the secret key. Never put it in the repo.
4. `npm run deploy`, then make one test booking.

The website cannot turn on WhatsApp for a customer already on file, because anyone can type any number. Staff do that at the counter.

Before real customers use it:

- Load the real services without the demo customers and bills, and point `elitevogue.in` at the Worker.
- For local development, `npm run dev:api` copies `api/.dev.vars.example` to `api/.dev.vars` (local counter key, and WhatsApp cancel links pointing at localhost).

-- Elite Vogue salon: one database shared by the counter app and the booking website.
-- All times are stored as local India time strings: 'YYYY-MM-DDTHH:MM' (no time zone).

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE customers (
  id                 INTEGER PRIMARY KEY,
  phone              TEXT NOT NULL UNIQUE,          -- 10 digits, no +91
  name               TEXT NOT NULL,
  gender             TEXT,                          -- 'M', 'F' or NULL
  birthday           TEXT,                          -- 'YYYY-MM-DD'
  notes              TEXT,
  preferred_staff_id INTEGER REFERENCES staff(id),
  whatsapp_opt_in    INTEGER NOT NULL DEFAULT 0,
  opt_in_at          TEXT,
  reminders_paused   INTEGER NOT NULL DEFAULT 0,
  source             TEXT NOT NULL DEFAULT 'walk-in', -- walk-in, website, notebook
  created_at         TEXT NOT NULL
);

CREATE TABLE services (
  id                INTEGER PRIMARY KEY,
  category          TEXT NOT NULL,
  name              TEXT NOT NULL,
  for_whom          TEXT NOT NULL DEFAULT 'All',    -- Men, Women, All
  price             INTEGER NOT NULL,               -- rupees
  price_type        TEXT NOT NULL DEFAULT 'Fixed',  -- Fixed or From
  duration_min      INTEGER NOT NULL DEFAULT 30,
  remind_after_days INTEGER NOT NULL DEFAULT 25,
  active            INTEGER NOT NULL DEFAULT 1,
  sort              INTEGER NOT NULL DEFAULT 0
);

-- Per-customer reminder interval for one service; overrides services.remind_after_days.
CREATE TABLE customer_service_reminders (
  customer_id       INTEGER NOT NULL REFERENCES customers(id),
  service_id        INTEGER NOT NULL REFERENCES services(id),
  remind_after_days INTEGER,
  paused            INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (customer_id, service_id)
);

CREATE TABLE staff (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL,
  phone     TEXT,
  photo_key TEXT,                                   -- R2 key, or a demo image path
  role      TEXT,                                   -- shown on the website, e.g. 'Senior stylist'
  active    INTEGER NOT NULL DEFAULT 1,
  color     TEXT NOT NULL DEFAULT '#c9a227',
  sort      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE staff_services (
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  PRIMARY KEY (staff_id, service_id)
);

-- One row per working weekday (0 = Sunday). No row = weekly off.
CREATE TABLE staff_hours (
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  weekday  INTEGER NOT NULL,
  start    TEXT NOT NULL,                           -- 'HH:MM'
  end      TEXT NOT NULL,
  PRIMARY KEY (staff_id, weekday)
);

CREATE TABLE staff_leaves (
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  date     TEXT NOT NULL,
  PRIMARY KEY (staff_id, date)
);

-- Whole-salon closed days, or different hours on a day (holidays).
CREATE TABLE special_days (
  date   TEXT PRIMARY KEY,
  closed INTEGER NOT NULL DEFAULT 1,
  open   TEXT,                                      -- 'HH:MM' when not closed
  close  TEXT,
  note   TEXT
);

CREATE TABLE appointments (
  id           INTEGER PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  staff_id     INTEGER NOT NULL REFERENCES staff(id),
  start_at     TEXT NOT NULL,
  end_at       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'booked',      -- booked, done, cancelled, no-show
  channel      TEXT NOT NULL DEFAULT 'counter',     -- website, counter
  cancel_token TEXT NOT NULL UNIQUE,
  notes        TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX appointments_staff_day ON appointments(staff_id, start_at);

CREATE TABLE appointment_items (
  appointment_id INTEGER NOT NULL REFERENCES appointments(id),
  service_id     INTEGER NOT NULL REFERENCES services(id),
  duration_min   INTEGER NOT NULL,
  price          INTEGER NOT NULL
);

CREATE TABLE products (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  brand        TEXT,
  price        INTEGER NOT NULL,
  stock_qty    INTEGER NOT NULL DEFAULT 0,
  low_stock_at INTEGER NOT NULL DEFAULT 3,
  active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE bills (
  id             INTEGER PRIMARY KEY,
  bill_no        TEXT NOT NULL UNIQUE,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  appointment_id INTEGER REFERENCES appointments(id),
  subtotal       INTEGER NOT NULL,
  discount       INTEGER NOT NULL DEFAULT 0,
  tax            INTEGER NOT NULL DEFAULT 0,
  total          INTEGER NOT NULL,
  payment_mode   TEXT NOT NULL,                     -- cash, upi, card
  status         TEXT NOT NULL DEFAULT 'active',    -- active, void
  created_at     TEXT NOT NULL,
  edited_at      TEXT,
  edit_log       TEXT                               -- JSON array of {at, what}
);
CREATE INDEX bills_created ON bills(created_at);

CREATE TABLE bill_items (
  id         INTEGER PRIMARY KEY,
  bill_id    INTEGER NOT NULL REFERENCES bills(id),
  kind       TEXT NOT NULL,                         -- service, product
  service_id INTEGER REFERENCES services(id),
  product_id INTEGER REFERENCES products(id),
  name       TEXT NOT NULL,                         -- copied at billing time
  staff_id   INTEGER REFERENCES staff(id),
  qty        INTEGER NOT NULL DEFAULT 1,
  price      INTEGER NOT NULL                       -- per unit, copied at billing time
);

CREATE TABLE stock_moves (
  id         INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        INTEGER NOT NULL,                      -- + in, - out
  reason     TEXT NOT NULL,                         -- sale, stock-in, correction, bill-edit
  bill_id    INTEGER REFERENCES bills(id),
  note       TEXT,
  at         TEXT NOT NULL
);

-- Every WhatsApp message, queued or sent. In mock mode they stay here as the outbox.
CREATE TABLE messages (
  id            INTEGER PRIMARY KEY,
  customer_id   INTEGER REFERENCES customers(id),
  phone         TEXT NOT NULL,
  template      TEXT NOT NULL,                      -- opt_in, bill, booking_confirmed, appointment_reminder, service_due
  body          TEXT NOT NULL,
  params        TEXT,                               -- JSON of template variables, for the live WhatsApp API
  scheduled_for TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'scheduled',  -- scheduled, sent, mocked, cancelled, failed, skipped
  sent_at       TEXT,
  ref_type      TEXT,                               -- bill, appointment, service
  ref_id        INTEGER,
  created_at    TEXT NOT NULL
);
CREATE INDEX messages_due ON messages(status, scheduled_for);

-- Price changes, bill edits and deletions, for an owner to trace without logins.
CREATE TABLE audit_log (
  id        INTEGER PRIMARY KEY,
  at        TEXT NOT NULL,
  action    TEXT NOT NULL,
  entity    TEXT NOT NULL,
  entity_id INTEGER,
  detail    TEXT
);

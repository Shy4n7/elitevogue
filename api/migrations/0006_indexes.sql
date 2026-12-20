-- Lookups by customer read only that customer's rows instead of the whole table (D1 bills by rows read).
CREATE INDEX IF NOT EXISTS bills_customer ON bills(customer_id, status, created_at);
CREATE INDEX IF NOT EXISTS appointments_customer ON appointments(customer_id);
CREATE INDEX IF NOT EXISTS messages_customer ON messages(customer_id, template);
CREATE INDEX IF NOT EXISTS messages_ref ON messages(ref_type, ref_id);
CREATE INDEX IF NOT EXISTS bill_items_bill ON bill_items(bill_id);
CREATE INDEX IF NOT EXISTS appointment_items_appt ON appointment_items(appointment_id);
CREATE INDEX IF NOT EXISTS bills_appointment ON bills(appointment_id);

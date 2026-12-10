ALTER TABLE admin_access ADD COLUMN role text NOT NULL DEFAULT 'admin' CHECK(role IN ('admin','staff'));

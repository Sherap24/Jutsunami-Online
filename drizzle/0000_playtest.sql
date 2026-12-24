CREATE TABLE arenas (
  code TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  expiry INTEGER NOT NULL,
  snapshot TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX arenas_expiry ON arenas(expiry);
--> statement-breakpoint
CREATE TABLE admissions (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expiry INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX admissions_expiry ON admissions(expiry);

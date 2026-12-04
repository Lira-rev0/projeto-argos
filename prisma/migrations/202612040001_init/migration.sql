CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TYPE "Category" AS ENUM ('CAMERA','LENS','AUDIO','LIGHT','PROJECTION','OTHER');
CREATE TYPE "RentalStatus" AS ENUM ('RESERVED','OUT','RETURNED','CANCELED');
CREATE TABLE "Operator" (
  id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, password TEXT NOT NULL
);
CREATE TABLE "Session" (
  token TEXT PRIMARY KEY, "operatorId" INTEGER NOT NULL REFERENCES "Operator"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "Session_expiresAt_idx" ON "Session" ("expiresAt");
CREATE TABLE "Customer" (id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL);
CREATE TABLE "Equipment" (
  id UUID PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, category "Category" NOT NULL,
  "dailyRate" INTEGER NOT NULL CHECK ("dailyRate" > 0)
);
CREATE TABLE "Rental" (
  id UUID PRIMARY KEY,
  "equipmentId" UUID NOT NULL REFERENCES "Equipment"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "customerId" UUID NOT NULL REFERENCES "Customer"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "startsAt" TIMESTAMPTZ(3) NOT NULL, "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "pickedUpAt" TIMESTAMPTZ(3), "returnedAt" TIMESTAMPTZ(3),
  status "RentalStatus" NOT NULL DEFAULT 'RESERVED',
  "rateAtRental" INTEGER NOT NULL CHECK ("rateAtRental" > 0),
  CHECK ("startsAt" < "endsAt"),
  CHECK ((status IN ('RESERVED','CANCELED') AND "pickedUpAt" IS NULL AND "returnedAt" IS NULL)
      OR (status = 'OUT' AND "pickedUpAt" IS NOT NULL AND "returnedAt" IS NULL)
      OR (status = 'RETURNED' AND "pickedUpAt" IS NOT NULL AND "returnedAt" >= "pickedUpAt" AND "returnedAt" IS NOT NULL)),
  CONSTRAINT "rental_no_overlap" EXCLUDE USING gist (
    "equipmentId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE (status IN ('RESERVED', 'OUT'))
);
CREATE UNIQUE INDEX "rental_one_out" ON "Rental" ("equipmentId") WHERE status = 'OUT';
CREATE INDEX "Rental_equipmentId_idx" ON "Rental" ("equipmentId");
CREATE INDEX "Rental_customerId_idx" ON "Rental" ("customerId");
CREATE INDEX "Rental_status_startsAt_idx" ON "Rental" (status, "startsAt");

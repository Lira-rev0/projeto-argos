CREATE TABLE "Product" (
  "id" UUID PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "unitPrice" INTEGER NOT NULL CHECK ("unitPrice" > 0),
  "stock" INTEGER NOT NULL DEFAULT 0 CHECK ("stock" >= 0)
);

CREATE TABLE "StockEntry" (
  "id" UUID PRIMARY KEY,
  "productId" UUID NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "StockEntry_productId_idx" ON "StockEntry"("productId");

CREATE TABLE "Sale" (
  "id" UUID PRIMARY KEY,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "SaleItem" (
  "saleId" UUID NOT NULL REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" UUID NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "unitPrice" INTEGER NOT NULL CHECK ("unitPrice" > 0),
  PRIMARY KEY ("saleId", "productId")
);
CREATE INDEX "SaleItem_productId_idx" ON "SaleItem"("productId");

-- CreateTable
CREATE TABLE "PriceHistory" (
    "assetId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "close" DECIMAL(28,10) NOT NULL,

    CONSTRAINT "PriceHistory_pkey" PRIMARY KEY ("assetId","date")
);

-- CreateTable
CREATE TABLE "FxHistory" (
    "pair" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(20,8) NOT NULL,

    CONSTRAINT "FxHistory_pkey" PRIMARY KEY ("pair","date")
);

-- AddForeignKey
ALTER TABLE "PriceHistory" ADD CONSTRAINT "PriceHistory_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;


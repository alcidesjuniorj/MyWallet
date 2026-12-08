-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "cnpj" TEXT;

-- AlterTable
ALTER TABLE "BrokerAccount" ADD COLUMN     "cnpj" TEXT,
ADD COLUMN     "notes" TEXT;

-- CreateTable
CREATE TABLE "AssetFundamentals" (
    "assetId" TEXT NOT NULL,
    "peAuto" DECIMAL(14,4),
    "pbAuto" DECIMAL(14,4),
    "dyAuto" DECIMAL(14,4),
    "autoFetchedAt" TIMESTAMP(3),
    "peManual" DECIMAL(14,4),
    "pbManual" DECIMAL(14,4),
    "dyManual" DECIMAL(14,4),
    "manualUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "AssetFundamentals_pkey" PRIMARY KEY ("assetId")
);

-- AddForeignKey
ALTER TABLE "AssetFundamentals" ADD CONSTRAINT "AssetFundamentals_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;


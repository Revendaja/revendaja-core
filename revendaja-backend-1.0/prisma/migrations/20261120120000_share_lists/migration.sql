-- CreateTable
CREATE TABLE "share_lists" (
    "id" TEXT NOT NULL,
    "store_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "product_ids" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "share_lists_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "share_lists_code_key" ON "share_lists"("code");

-- CreateIndex
CREATE UNIQUE INDEX "share_lists_store_id_signature_key" ON "share_lists"("store_id", "signature");

-- AddForeignKey
ALTER TABLE "share_lists" ADD CONSTRAINT "share_lists_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

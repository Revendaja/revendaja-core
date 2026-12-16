-- CreateEnum
CREATE TYPE "FiscalRegime" AS ENUM ('simples_nacional', 'simples_excesso', 'regime_normal', 'mei');

-- CreateEnum
CREATE TYPE "FiscalEnvironment" AS ENUM ('homologacao', 'producao');

-- CreateEnum
CREATE TYPE "FiscalDocumentModel" AS ENUM ('nfce', 'nfe');

-- CreateEnum
CREATE TYPE "FiscalPrintFormat" AS ENUM ('mm80', 'mm58', 'a4');

-- CreateEnum
CREATE TYPE "FiscalInvoiceStatus" AS ENUM ('pending', 'action_required', 'processing', 'authorized', 'rejected', 'denied', 'cancelled');

-- AlterTable
ALTER TABLE "store_products" ADD COLUMN     "cest" TEXT,
ADD COLUMN     "fiscal_profile_id" TEXT,
ADD COLUMN     "ncm" TEXT;

-- CreateTable
CREATE TABLE "fiscal_settings" (
    "id" TEXT NOT NULL,
    "store_id" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "trade_name" TEXT,
    "state_registration" TEXT NOT NULL,
    "regime" "FiscalRegime" NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "zip_code" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "complement" TEXT,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "provider_company_id" INTEGER,
    "token_production" TEXT,
    "token_homologation" TEXT,
    "certificate_expires_at" TIMESTAMP(3),
    "has_csc_production" BOOLEAN NOT NULL DEFAULT false,
    "has_csc_homologation" BOOLEAN NOT NULL DEFAULT false,
    "environment" "FiscalEnvironment" NOT NULL DEFAULT 'homologacao',
    "auto_emit" BOOLEAN NOT NULL DEFAULT false,
    "default_model" "FiscalDocumentModel" NOT NULL DEFAULT 'nfce',
    "print_format" "FiscalPrintFormat" NOT NULL DEFAULT 'mm80',
    "card_payment_code" TEXT NOT NULL DEFAULT '03',
    "ibs_cbs_enabled" BOOLEAN NOT NULL DEFAULT false,
    "cbs_rate" DECIMAL(7,4) NOT NULL DEFAULT 0.9,
    "ibs_state_rate" DECIMAL(7,4) NOT NULL DEFAULT 0.1,
    "ibs_city_rate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_tax_profiles" (
    "id" TEXT NOT NULL,
    "store_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "ncm" TEXT,
    "cest" TEXT,
    "origin" INTEGER NOT NULL DEFAULT 0,
    "cfop" TEXT NOT NULL,
    "cfop_interstate" TEXT NOT NULL,
    "icms_code" TEXT NOT NULL,
    "icms_rate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "pis_code" TEXT NOT NULL,
    "pis_rate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "cofins_code" TEXT NOT NULL,
    "cofins_rate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "ibs_cbs_code" TEXT NOT NULL DEFAULT '000',
    "ibs_cbs_class" TEXT NOT NULL DEFAULT '000001',
    "unit" TEXT NOT NULL DEFAULT 'UN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_tax_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_invoices" (
    "id" TEXT NOT NULL,
    "store_id" TEXT,
    "sale_id" TEXT,
    "active_sale_id" TEXT,
    "sale_number" INTEGER NOT NULL,
    "cnpj" TEXT NOT NULL,
    "model" "FiscalDocumentModel" NOT NULL,
    "environment" "FiscalEnvironment" NOT NULL,
    "status" "FiscalInvoiceStatus" NOT NULL,
    "ref" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "recipient" JSONB,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT,
    "sefaz_status" TEXT,
    "access_key" TEXT,
    "number" TEXT,
    "series" TEXT,
    "danfe_path" TEXT,
    "xml_path" TEXT,
    "xml" TEXT,
    "cancel_xml" TEXT,
    "authorized_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "corrections" JSONB,
    "next_check_at" TIMESTAMP(3),
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_settings_store_id_key" ON "fiscal_settings"("store_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_settings_cnpj_key" ON "fiscal_settings"("cnpj");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_tax_profiles_store_id_name_key" ON "fiscal_tax_profiles"("store_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_invoices_active_sale_id_key" ON "fiscal_invoices"("active_sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_invoices_ref_key" ON "fiscal_invoices"("ref");

-- CreateIndex
CREATE INDEX "fiscal_invoices_store_id_created_at_idx" ON "fiscal_invoices"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "fiscal_invoices_sale_id_idx" ON "fiscal_invoices"("sale_id");

-- CreateIndex
CREATE INDEX "fiscal_invoices_status_next_check_at_idx" ON "fiscal_invoices"("status", "next_check_at");

-- CreateIndex
CREATE INDEX "store_products_fiscal_profile_id_idx" ON "store_products"("fiscal_profile_id");

-- AddForeignKey
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_fiscal_profile_id_fkey" FOREIGN KEY ("fiscal_profile_id") REFERENCES "fiscal_tax_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_settings" ADD CONSTRAINT "fiscal_settings_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_profiles" ADD CONSTRAINT "fiscal_tax_profiles_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_invoices" ADD CONSTRAINT "fiscal_invoices_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_invoices" ADD CONSTRAINT "fiscal_invoices_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


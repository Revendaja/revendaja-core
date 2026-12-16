import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from '@fastify/type-provider-zod';
import { authenticate } from '../../shared/middlewares/authenticate';
import { requireVerified } from '../../shared/middlewares/requireVerified';
import {
  addCorrection,
  cancelInvoice,
  createProfile,
  deleteProfile,
  exportMonth,
  getDanfe,
  getOverview,
  getXml,
  invalidateNumbers,
  listInvoices,
  listProducts,
  listProfiles,
  listSaleInvoices,
  listSalesWithoutInvoice,
  refreshInvoice,
  requestBulk,
  requestInvoice,
  saveCompany,
  updatePreferences,
  updateProducts,
  updateProfile,
} from './fiscal.controller';
import {
  bulkInvoicesResponseSchema,
  bulkInvoicesSchema,
  cancelInvoiceSchema,
  correctionSchema,
  exportQuerySchema,
  fiscalProductsResponseSchema,
  idParamsSchema,
  inutilizationResponseSchema,
  inutilizationSchema,
  invoiceOnlyResponseSchema,
  invoicesResponseSchema,
  listFiscalProductsQuerySchema,
  listInvoicesQuerySchema,
  overviewResponseSchema,
  paginatedInvoicesResponseSchema,
  requestInvoiceSchema,
  saleIdParamsSchema,
  salesWithoutInvoiceQuerySchema,
  salesWithoutInvoiceResponseSchema,
  saveCompanySchema,
  settingsOnlyResponseSchema,
  taxProfileOnlyResponseSchema,
  taxProfileSchema,
  taxProfilesResponseSchema,
  updateFiscalProductsResponseSchema,
  updateFiscalProductsSchema,
  updatePreferencesSchema,
} from './fiscal.schema';

const VERIFIED = requireVerified('Confirme seu e-mail antes de gerenciar a loja.');

export async function fiscalRoutes(app: FastifyInstance): Promise<void> {
  const server = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = [authenticate, VERIFIED];
  const common = { tags: ['fiscal'], security: [{ bearerAuth: [] }] };

  // --- Configuração ----------------------------------------------------------

  server.get(
    '/fiscal/settings',
    {
      preHandler,
      schema: {
        ...common,
        summary:
          'Situação fiscal da loja: se o módulo está disponível, se o plano permite e, se a empresa já foi cadastrada, as configurações.',
        response: { 200: overviewResponseSchema },
      },
    },
    getOverview,
  );

  server.put(
    '/fiscal/settings/company',
    {
      preHandler,
      // Cada chamada fala com o emissor e tenta abrir um certificado com uma senha.
      config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: {
        ...common,
        summary:
          'Cadastra ou atualiza a empresa emitente. O certificado A1 (obrigatório no primeiro cadastro), a senha e o CSC seguem para o emissor e não são gravados.',
        body: saveCompanySchema,
        response: { 200: settingsOnlyResponseSchema },
      },
    },
    saveCompany,
  );

  server.patch(
    '/fiscal/settings',
    {
      preHandler,
      schema: {
        ...common,
        summary:
          'Preferências de emissão: ambiente, emissão automática, modelo padrão, formato de impressão e IBS/CBS. Só muda o que vier.',
        body: updatePreferencesSchema,
        response: { 200: settingsOnlyResponseSchema },
      },
    },
    updatePreferences,
  );

  // --- Grupos tributários ----------------------------------------------------

  server.get(
    '/fiscal/tax-profiles',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Lista os grupos tributários da loja (o padrão primeiro).',
        response: { 200: taxProfilesResponseSchema },
      },
    },
    listProfiles,
  );

  server.post(
    '/fiscal/tax-profiles',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Cria um grupo tributário. O primeiro da loja já nasce como padrão.',
        body: taxProfileSchema,
        response: { 201: taxProfileOnlyResponseSchema },
      },
    },
    createProfile,
  );

  server.put(
    '/fiscal/tax-profiles/:id',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Substitui os dados de um grupo tributário.',
        params: idParamsSchema,
        body: taxProfileSchema,
        response: { 200: taxProfileOnlyResponseSchema },
      },
    },
    updateProfile,
  );

  server.delete(
    '/fiscal/tax-profiles/:id',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Apaga um grupo tributário. Os produtos que o usavam voltam para o grupo padrão.',
        params: idParamsSchema,
      },
    },
    deleteProfile,
  );

  // --- Produtos --------------------------------------------------------------

  server.get(
    '/fiscal/products',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Produtos da loja com os dados fiscais de cada um (grupo, NCM e CEST).',
        querystring: listFiscalProductsQuerySchema,
        response: { 200: fiscalProductsResponseSchema },
      },
    },
    listProducts,
  );

  server.patch(
    '/fiscal/products',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Altera grupo tributário, NCM e/ou CEST de um ou mais produtos da loja.',
        body: updateFiscalProductsSchema,
        response: { 200: updateFiscalProductsResponseSchema },
      },
    },
    updateProducts,
  );

  // --- Notas -----------------------------------------------------------------

  server.get(
    '/fiscal/invoices',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Notas fiscais da loja, mais recentes primeiro, com filtro de situação e modelo.',
        querystring: listInvoicesQuerySchema,
        response: { 200: paginatedInvoicesResponseSchema },
      },
    },
    listInvoices,
  );

  server.post(
    '/fiscal/invoices',
    {
      preHandler,
      schema: {
        ...common,
        summary:
          'Emite a nota de uma venda (NFC-e ou NF-e). Espera o emissor e devolve a nota com o resultado. 409 se a venda já tem nota viva.',
        body: requestInvoiceSchema,
        response: { 201: invoiceOnlyResponseSchema },
      },
    },
    requestInvoice,
  );

  server.post(
    '/fiscal/invoices/bulk',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Coloca na fila a nota de várias vendas pagas, no modelo padrão da loja.',
        body: bulkInvoicesSchema,
        response: { 202: bulkInvoicesResponseSchema },
      },
    },
    requestBulk,
  );

  server.get(
    '/fiscal/sales-without-invoice',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Vendas pagas que não têm nota fiscal emitida nem em emissão.',
        querystring: salesWithoutInvoiceQuerySchema,
        response: { 200: salesWithoutInvoiceResponseSchema },
      },
    },
    listSalesWithoutInvoice,
  );

  server.get(
    '/fiscal/sales/:saleId/invoices',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Notas fiscais de uma venda, a mais recente primeiro.',
        params: saleIdParamsSchema,
        response: { 200: invoicesResponseSchema },
      },
    },
    listSaleInvoices,
  );

  server.post(
    '/fiscal/invoices/:id/refresh',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Consulta o emissor e atualiza a situação da nota.',
        params: idParamsSchema,
        response: { 200: invoiceOnlyResponseSchema },
      },
    },
    refreshInvoice,
  );

  server.post(
    '/fiscal/invoices/:id/cancel',
    {
      preHandler,
      schema: {
        ...common,
        summary:
          'Cancela uma nota autorizada na SEFAZ, com justificativa de 15 a 255 caracteres. Prazo usual: 30 minutos na NFC-e e 24 horas na NF-e.',
        params: idParamsSchema,
        body: cancelInvoiceSchema,
        response: { 200: invoiceOnlyResponseSchema },
      },
    },
    cancelInvoice,
  );

  server.post(
    '/fiscal/invoices/:id/correction',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Emite uma carta de correção para uma NF-e autorizada.',
        params: idParamsSchema,
        body: correctionSchema,
        response: { 200: invoiceOnlyResponseSchema },
      },
    },
    addCorrection,
  );

  server.post(
    '/fiscal/inutilizations',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Inutiliza uma faixa de numeração que não será usada (quebra de sequência).',
        body: inutilizationSchema,
        response: { 200: inutilizationResponseSchema },
      },
    },
    invalidateNumbers,
  );

  // --- Arquivos (respondem o arquivo, não JSON) ------------------------------

  server.get(
    '/fiscal/invoices/:id/danfe',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'DANFE da nota para imprimir (HTML na NFC-e, PDF na NF-e).',
        params: idParamsSchema,
      },
    },
    getDanfe,
  );

  server.get(
    '/fiscal/invoices/:id/xml',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'XML autorizado da nota.',
        params: idParamsSchema,
      },
    },
    getXml,
  );

  server.get(
    '/fiscal/export',
    {
      preHandler,
      schema: {
        ...common,
        summary: 'Pacote .zip do mês para o contador: XMLs, cancelamentos e um resumo em CSV.',
        querystring: exportQuerySchema,
      },
    },
    exportMonth,
  );
}

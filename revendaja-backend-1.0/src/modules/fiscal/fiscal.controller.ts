import type { FastifyReply, FastifyRequest } from 'fastify';
import { fiscalService, type FileResult } from './fiscal.service';
import type {
  BulkInvoicesInput,
  ExportQuery,
  InutilizationBody,
  ListFiscalProductsQuery,
  ListInvoicesQuery,
  RequestInvoiceInput,
  SalesWithoutInvoiceQuery,
  SaveCompanyInput,
  TaxProfileInput,
  UpdateFiscalProductsInput,
  UpdatePreferencesInput,
} from './fiscal.schema';

type Id = { id: string };
const userId = (request: FastifyRequest) => request.userId as string;

function sendFile(reply: FastifyReply, file: FileResult) {
  return reply
    .header('content-type', file.contentType)
    .header('content-disposition', `attachment; filename="${file.filename}"`)
    .header('cache-control', 'private, no-store')
    .send(file.body);
}

export async function getOverview(request: FastifyRequest, reply: FastifyReply) {
  return reply.send(await fiscalService.overview(userId(request)));
}

export async function saveCompany(
  request: FastifyRequest<{ Body: SaveCompanyInput }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.saveCompany(userId(request), request.body));
}

export async function updatePreferences(
  request: FastifyRequest<{ Body: UpdatePreferencesInput }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.updatePreferences(userId(request), request.body));
}

export async function listProfiles(request: FastifyRequest, reply: FastifyReply) {
  return reply.send({ items: await fiscalService.listProfiles(userId(request)) });
}

export async function createProfile(
  request: FastifyRequest<{ Body: TaxProfileInput }>,
  reply: FastifyReply,
) {
  return reply.status(201).send(await fiscalService.createProfile(userId(request), request.body));
}

export async function updateProfile(
  request: FastifyRequest<{ Params: Id; Body: TaxProfileInput }>,
  reply: FastifyReply,
) {
  return reply.send(
    await fiscalService.updateProfile(userId(request), request.params.id, request.body),
  );
}

export async function deleteProfile(request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) {
  await fiscalService.deleteProfile(userId(request), request.params.id);
  return reply.status(204).send();
}

export async function listProducts(
  request: FastifyRequest<{ Querystring: ListFiscalProductsQuery }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.listProducts(userId(request), request.query));
}

export async function updateProducts(
  request: FastifyRequest<{ Body: UpdateFiscalProductsInput }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.updateProducts(userId(request), request.body));
}

export async function listInvoices(
  request: FastifyRequest<{ Querystring: ListInvoicesQuery }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.listInvoices(userId(request), request.query));
}

export async function listSaleInvoices(
  request: FastifyRequest<{ Params: { saleId: string } }>,
  reply: FastifyReply,
) {
  return reply.send({
    items: await fiscalService.listSaleInvoices(userId(request), request.params.saleId),
  });
}

export async function listSalesWithoutInvoice(
  request: FastifyRequest<{ Querystring: SalesWithoutInvoiceQuery }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.salesWithoutInvoice(userId(request), request.query));
}

export async function requestInvoice(
  request: FastifyRequest<{ Body: RequestInvoiceInput }>,
  reply: FastifyReply,
) {
  return reply.status(201).send(await fiscalService.requestInvoice(userId(request), request.body));
}

export async function requestBulk(
  request: FastifyRequest<{ Body: BulkInvoicesInput }>,
  reply: FastifyReply,
) {
  return reply.status(202).send(await fiscalService.requestBulk(userId(request), request.body));
}

export async function refreshInvoice(request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) {
  return reply.send(await fiscalService.refreshInvoice(userId(request), request.params.id));
}

export async function cancelInvoice(
  request: FastifyRequest<{ Params: Id; Body: { reason: string } }>,
  reply: FastifyReply,
) {
  return reply.send(
    await fiscalService.cancelInvoice(userId(request), request.params.id, request.body.reason),
  );
}

export async function addCorrection(
  request: FastifyRequest<{ Params: Id; Body: { text: string } }>,
  reply: FastifyReply,
) {
  return reply.send(
    await fiscalService.addCorrection(userId(request), request.params.id, request.body.text),
  );
}

export async function invalidateNumbers(
  request: FastifyRequest<{ Body: InutilizationBody }>,
  reply: FastifyReply,
) {
  return reply.send(await fiscalService.invalidateNumbers(userId(request), request.body));
}

export async function getDanfe(request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) {
  return sendFile(reply, await fiscalService.getDanfe(userId(request), request.params.id));
}

export async function getXml(request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) {
  return sendFile(reply, await fiscalService.getXml(userId(request), request.params.id));
}

export async function exportMonth(
  request: FastifyRequest<{ Querystring: ExportQuery }>,
  reply: FastifyReply,
) {
  return sendFile(reply, await fiscalService.exportMonth(userId(request), request.query));
}

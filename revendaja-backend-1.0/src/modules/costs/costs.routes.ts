import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from '@fastify/type-provider-zod';
import { z } from 'zod';
import { authenticate } from '../../shared/middlewares/authenticate';
import { requireAdmin } from '../../shared/middlewares/requireAdmin';
import { costsService } from './costs.service';

const querySchema = z.object({
  // `true` ignora o cache e pergunta de novo a cada provedor.
  refresh: z.enum(['true', 'false']).default('false'),
});

const limit = z.number().positive().max(10_000_000).nullable();

const settingsSchema = z.object({
  usdBrl: z.number().min(1).max(50),
  limits: z.object({
    total: limit,
    neon: limit,
    fly: limit,
    upstash: limit,
    s3: limit,
    openai: limit,
  }),
});

type Query = z.infer<typeof querySchema>;
type Settings = z.infer<typeof settingsSchema>;

// Página Gastos do painel admin: quanto a infraestrutura está custando neste mês.
export async function costsRoutes(app: FastifyInstance): Promise<void> {
  const server = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = [authenticate, requireAdmin];
  const base = { tags: ['admin'], security: [{ bearerAuth: [] }] };

  server.get(
    '/admin/costs',
    {
      preHandler,
      schema: {
        ...base,
        summary:
          'Gasto do mês e previsão até o fim dele, por serviço (Neon, Fly, Upstash, S3, OpenAI), em reais, com os limites configurados.',
        querystring: querySchema,
      },
    },
    async (request: FastifyRequest<{ Querystring: Query }>, reply: FastifyReply) =>
      reply.send(await costsService.overview({ refresh: request.query.refresh === 'true' })),
  );

  server.put(
    '/admin/costs/settings',
    {
      preHandler,
      schema: {
        ...base,
        summary:
          'Define a cotação do dólar e o limite mensal em R$ de cada serviço (null = sem limite).',
        body: settingsSchema,
      },
    },
    async (request: FastifyRequest<{ Body: Settings }>, reply: FastifyReply) =>
      reply.send(await costsService.updateSettings(request.body)),
  );
}

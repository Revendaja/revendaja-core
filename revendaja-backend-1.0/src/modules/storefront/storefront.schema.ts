import { z } from 'zod';
import { storefrontConfigSchema } from './storefront.config';
import { normalizeCouponCode } from '../coupons/coupons.discount';
import {
  createPaymentMethodSchema,
  fulfillmentSchema,
  paymentMethodSchema,
  saleItemsSchema,
  saleStatusSchema,
} from '../sales/sales.schema';

// O usuário (handle) da loja na URL da vitrine: sempre minúsculo.
export const storefrontParamsSchema = z.object({
  handle: z.string().trim().toLowerCase().min(1).max(60),
});

export const storefrontProductParamsSchema = storefrontParamsSchema.extend({
  productId: z.string().uuid(),
});

// Teto de produtos num link compartilhado (a URL precisa caber no WhatsApp).
export const MAX_SHARED_PRODUCTS = 150;

// Código do link curto: 8 caracteres alfanuméricos (base62).
export const SHARE_CODE_PATTERN = /^[0-9A-Za-z]{8}$/;

// Os ids do link podem vir como UUID (36 caracteres) ou compactos: os 16 bytes do UUID em base64url
// (22 caracteres), para caber mais produtos na mesma URL. Devolve null se não for nenhum dos dois.
export function decodeSharedProductId(token: string): string | null {
  if (z.string().uuid().safeParse(token).success) return token.toLowerCase();
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const hex = Buffer.from(token, 'base64url').toString('hex');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const storefrontQuerySchema = z.object({
  // Nome ou código de barras (mesma regra da busca de produtos da loja).
  search: z.string().trim().min(1).optional(),
  // Atalhos de categoria da vitrine: só os produtos dessa categoria própria da loja / dessa marca.
  category: z.string().uuid().optional(),
  brand: z.coerce.number().int().positive().optional(),
  // Link de "produtos selecionados" (compartilhado pelo app): ids separados por vírgula.
  ids: z
    .string()
    .transform((value, ctx) => {
      const tokens = value
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      const ids = tokens.map(decodeSharedProductId);
      if (ids.some((id) => id === null)) {
        ctx.addIssue({ code: 'custom', message: 'Link de produtos inválido.' });
        return z.NEVER;
      }
      return ids as string[];
    })
    .pipe(z.array(z.string().uuid()).min(1).max(MAX_SHARED_PRODUCTS))
    .optional(),
  // Link curto de produtos selecionados (`?lista=<código>`), criado por POST /store/share-lists.
  list: z.string().regex(SHARE_CODE_PATTERN).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(60).default(20),
});

// Lista compartilhada: o app manda os ids dos produtos da loja e recebe o link curto.
export const MAX_SHARE_LIST_PRODUCTS = 500;
export const createShareListSchema = z.object({
  productIds: z.array(z.string().uuid()).min(1).max(MAX_SHARE_LIST_PRODUCTS),
});
export const shareListResponseSchema = z.object({
  code: z.string(),
  // Link pronto para compartilhar: `<vitrine da loja>/?lista=<code>`.
  url: z.string(),
});

const MAX_INSTALLMENTS = 24;
const MIN_ADDRESS = 8;
const MAX_ADDRESS = 300;
// Mesmo teto do total da venda (DECIMAL(12,2)).
const MAX_CHANGE_FOR = 9_999_999_999.99;

// Pedido do cliente. O preço NUNCA vem do cliente: o servidor usa o preço atual do produto.
export const onlineOrderSchema = z
  .object({
    // Gerado pelo revendaja-web (UUID) a cada tentativa de "finalizar pedido": repetir o mesmo
    // id devolve o mesmo pedido em vez de duplicá-lo (e de baixar o estoque de novo).
    clientRequestId: z.string().uuid(),
    customerName: z.string().trim().min(1).max(120),
    // A loja precisa falar com o cliente para combinar o pagamento. Aceita máscara: guarda só os dígitos.
    customerWhatsapp: z
      .string()
      .transform((value) => value.replace(/\D/g, ''))
      .pipe(z.string().min(10).max(15)),
    // Retirada na loja ou entrega.
    fulfillment: fulfillmentSchema,
    // Obrigatório na entrega (rua, número, bairro...). Texto livre do cliente.
    deliveryAddress: z.string().trim().min(MIN_ADDRESS).max(MAX_ADDRESS).nullish(),
    paymentMethod: createPaymentMethodSchema,
    // Só para cartão. Ausente no cartão = 1 parcela.
    installments: z.number().int().min(1).max(MAX_INSTALLMENTS).nullish(),
    // Só entrega paga em dinheiro: "troco para quanto" (a nota que o cliente vai entregar).
    // Ausente/null = não precisa de troco. Que seja >= total do pedido, só o servidor sabe checar.
    cashChangeFor: z.number().positive().max(MAX_CHANGE_FOR).nullish(),
    // Cupom de desconto digitado no carrinho. O servidor confere e calcula o desconto ao gravar.
    couponCode: z.string().max(40).transform(normalizeCouponCode).nullish(),
    items: saleItemsSchema,
  })
  .superRefine((data, ctx) => {
    if (data.installments != null && data.paymentMethod !== 'card') {
      ctx.addIssue({
        code: 'custom',
        message: 'Parcelas só se aplicam ao pagamento no cartão.',
        path: ['installments'],
      });
    }
    if (data.fulfillment === 'delivery' && !data.deliveryAddress) {
      ctx.addIssue({
        code: 'custom',
        message: 'Informe o endereço de entrega.',
        path: ['deliveryAddress'],
      });
    }
    if (data.fulfillment === 'pickup' && data.deliveryAddress) {
      ctx.addIssue({
        code: 'custom',
        message: 'Endereço só se aplica à entrega.',
        path: ['deliveryAddress'],
      });
    }
    if (
      data.cashChangeFor != null &&
      !(data.fulfillment === 'delivery' && data.paymentMethod === 'cash')
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Troco só se aplica à entrega paga em dinheiro.',
        path: ['cashChangeFor'],
      });
    }
  });

const storefrontProductSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  brand: z.string(),
  image: z.string().nullable(),
  imageSm: z.string().nullable(),
  price: z.number(),
  promoPrice: z.number().nullable(),
  isPromoActive: z.boolean(),
  inStock: z.boolean(),
  isNew: z.boolean(),
});

export const storefrontProductDetailResponseSchema = z.object({
  product: storefrontProductSchema,
  related: z.array(storefrontProductSchema),
});

export const storefrontResponseSchema = z.object({
  store: z.object({
    storeName: z.string(),
    handle: z.string(),
    bio: z.string().nullable(),
    logo: z.string().nullable(),
    acceptedPaymentMethods: z.array(createPaymentMethodSchema),
  }),
  products: z.object({
    items: z.array(storefrontProductSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
  }),
});

const storefrontCategoryShortcutSchema = z.object({
  type: z.enum(['category', 'brand']),
  id: z.string(),
  name: z.string(),
  count: z.number().int(),
  image: z.string().nullable(),
});

const storefrontBrandSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  logo: z.string(),
});

export const storefrontHomeResponseSchema = z.object({
  store: z.object({
    storeName: z.string(),
    handle: z.string(),
    bio: z.string().nullable(),
    logo: z.string().nullable(),
    acceptedPaymentMethods: z.array(createPaymentMethodSchema),
    hideBranding: z.boolean(),
  }),
  config: storefrontConfigSchema,
  // Categoria traz as marcas dos produtos dela em `children` (menu pai > filho).
  categories: z.array(
    storefrontCategoryShortcutSchema.extend({
      children: z.array(storefrontCategoryShortcutSchema).optional(),
    }),
  ),
  // Marcas (só as que têm logo) dos produtos visíveis, as mais presentes primeiro.
  brands: z.array(storefrontBrandSchema),
  featured: z.array(storefrontProductSchema),
  offers: z.object({
    products: z.array(storefrontProductSchema),
    endsAt: z.date().nullable(),
  }),
  newArrivals: z.array(storefrontProductSchema),
});

export const storefrontCustomizationResponseSchema = z.object({
  config: storefrontConfigSchema,
  defaults: storefrontConfigSchema,
  customized: z.object({
    announcement: z.boolean(),
    banners: z.boolean(),
    hero: z.boolean(),
    benefits: z.boolean(),
    flash: z.boolean(),
    collections: z.boolean(),
  }),
});

export const onlineOrderResponseSchema = z.object({
  number: z.number().int(),
  status: saleStatusSchema,
  total: z.number(),
  paymentMethod: paymentMethodSchema,
  installments: z.number().int().nullable(),
  customerName: z.string(),
  fulfillment: fulfillmentSchema,
  deliveryAddress: z.string().nullable(),
  cashChangeFor: z.number().nullable(),
  // Desconto de cupom já abatido do `total` (0 = sem cupom) e o código usado.
  discount: z.number(),
  couponCode: z.string().nullable(),
  createdAt: z.date(),
  expiresAt: z.date(),
  items: z.array(
    z.object({
      productName: z.string(),
      quantity: z.number().int(),
      unitPrice: z.number(),
      subtotal: z.number(),
    }),
  ),
});

export const storeStatsResponseSchema = z.object({
  visitsLast7Days: z.number().int(),
  ordersCount: z.number().int(),
});

export type StorefrontParams = z.infer<typeof storefrontParamsSchema>;
export type CreateShareListBody = z.infer<typeof createShareListSchema>;
export type StorefrontQuery = z.infer<typeof storefrontQuerySchema>;
export type OnlineOrderBody = z.infer<typeof onlineOrderSchema>;

export type StorefrontProductParams = z.infer<typeof storefrontProductParamsSchema>;

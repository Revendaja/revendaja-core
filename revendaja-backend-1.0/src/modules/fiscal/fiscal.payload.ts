import { fromCents, toCents } from '../sales/sales.money';
import { isValidGtin, isValidTaxId } from './fiscal.documents';
import type {
  FiscalDocumentModel,
  FiscalEnvironment,
  FiscalRegime,
  FiscalSettings,
  ProductFiscalData,
  Recipient,
  SaleForInvoice,
  TaxProfile,
} from './fiscal.types';

// Monta o JSON da NFC-e/NF-e no formato da Focus NFe a partir de uma venda. Função pura: não fala com
// banco nem com o emissor. Se falta algum dado, devolve a lista do que falta (em português, pronta
// para a tela) em vez de mandar uma nota que a SEFAZ vai rejeitar.
// Nomes dos campos: https://campos.focusnfe.com.br/nfe/NotaFiscalXML.html

export interface BuildInvoiceInput {
  settings: FiscalSettings;
  sale: SaleForInvoice;
  products: ReadonlyMap<string, ProductFiscalData>;
  profiles: readonly TaxProfile[];
  model: FiscalDocumentModel;
  environment: FiscalEnvironment;
  recipient: Recipient | null;
  now: Date;
}

export type BuildInvoiceResult =
  { ok: true; payload: Record<string, unknown> } | { ok: false; problems: string[] };

// Simples Nacional e MEI informam o ICMS por CSOSN; regime normal e Simples com excesso de sublimite,
// por CST. A lista é o que o módulo sabe montar hoje para venda no varejo.
export const CSOSN_CODES = ['102', '103', '300', '400', '500'] as const;
export const ICMS_CST_CODES = ['00', '40', '41', '60'] as const;
export const PIS_COFINS_CODES = [
  '01',
  '02',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '49',
  '99',
] as const;
const PIS_COFINS_WITH_RATE = new Set(['01', '02']);
const PIS_COFINS_ZEROED = new Set(['49', '99']);
// Mercadoria com ICMS já recolhido por substituição tributária: o CEST é obrigatório.
const ICMS_ST_CODES = new Set(['500', '60']);

export function icmsCodesFor(regime: FiscalRegime): readonly string[] {
  return regime === 'simples_nacional' || regime === 'mei' ? CSOSN_CODES : ICMS_CST_CODES;
}

// A partir deste valor a NFC-e precisa identificar o consumidor.
const NFCE_IDENTIFICATION_THRESHOLD_CENTS = 10_000_00;

const HOMOLOGATION_ITEM = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const HOMOLOGATION_RECIPIENT = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

// Horário oficial de cada UF em relação a UTC. As que não estão aqui seguem Brasília (-3).
const UF_UTC_OFFSET: Record<string, number> = { AC: -5, AM: -4, MT: -4, MS: -4, RO: -4, RR: -4 };

export function formatEmissionDate(now: Date, uf: string): string {
  const offset = UF_UTC_OFFSET[uf] ?? -3;
  const local = new Date(now.getTime() + offset * 3_600_000);
  return `${local.toISOString().slice(0, 19)}-0${-offset}:00`;
}

// Divide `totalCents` proporcionalmente aos pesos, em centavos inteiros e sem perder nenhum: o que
// sobra do arredondamento vai para as maiores frações (método dos maiores restos).
export function allocate(totalCents: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  const safe = sum > 0 ? weights : weights.map(() => 1);
  const safeSum = sum > 0 ? sum : weights.length;

  const exact = safe.map((weight) => (totalCents * weight) / safeSum);
  const parts = exact.map(Math.floor);
  let missing = totalCents - parts.reduce((acc, part) => acc + part, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder) {
    if (missing <= 0) break;
    parts[index]! += 1;
    missing -= 1;
  }
  return parts;
}

interface Line {
  storeProductId: string | null;
  name: string;
  quantity: number;
  grossCents: number;
}

// Cada item da venda vira uma linha da nota. Um kit vira uma linha por produto que o compõe (cada um
// tem o seu NCM), com o preço do kit rateado pelo preço de cada componente.
function buildLines(sale: SaleForInvoice, products: BuildInvoiceInput['products']): Line[] {
  return sale.items.flatMap((item) => {
    const itemCents = toCents(item.unitPrice) * item.quantity;
    if (item.components.length === 0) {
      return [
        {
          storeProductId: item.storeProductId,
          name: item.name,
          quantity: item.quantity,
          grossCents: itemCents,
        },
      ];
    }
    const prices = item.components.map((component) => {
      const product = component.storeProductId ? products.get(component.storeProductId) : undefined;
      return product ? toCents(product.price) * component.quantity : 0;
    });
    const weights = prices.every((price) => price > 0)
      ? prices
      : item.components.map((component) => component.quantity);
    const shares = allocate(itemCents, weights);
    return item.components.map((component, index) => ({
      storeProductId: component.storeProductId,
      name: component.name,
      quantity: component.quantity,
      grossCents: shares[index]!,
    }));
  });
}

function percentOf(cents: number, rate: number): number {
  return Math.round((cents * rate) / 100);
}

function contributionFields(
  tax: 'pis' | 'cofins',
  code: string,
  rate: number,
  netCents: number,
): { fields: Record<string, unknown>; valueCents: number } {
  if (PIS_COFINS_WITH_RATE.has(code)) {
    const valueCents = percentOf(netCents, rate);
    return {
      valueCents,
      fields: {
        [`${tax}_situacao_tributaria`]: code,
        [`${tax}_base_calculo`]: fromCents(netCents),
        [`${tax}_aliquota_porcentual`]: rate,
        [`${tax}_valor`]: fromCents(valueCents),
      },
    };
  }
  if (PIS_COFINS_ZEROED.has(code)) {
    return {
      valueCents: 0,
      fields: {
        [`${tax}_situacao_tributaria`]: code,
        [`${tax}_base_calculo`]: 0,
        [`${tax}_aliquota_porcentual`]: 0,
        [`${tax}_valor`]: 0,
      },
    };
  }
  return { valueCents: 0, fields: { [`${tax}_situacao_tributaria`]: code } };
}

function paymentCode(sale: SaleForInvoice, settings: FiscalSettings): string {
  switch (sale.paymentMethod) {
    case 'cash':
      return '01';
    case 'pix':
      return '20';
    case 'on_account':
      return '05';
    case 'card':
      return (sale.installments ?? 1) > 1 ? '03' : settings.cardPaymentCode;
  }
}

function recipientProblems(input: BuildInvoiceInput, totalCents: number): string[] {
  const { model, recipient, sale, settings } = input;
  const problems: string[] = [];
  const document = recipient?.document;
  if (document && !isValidTaxId(document)) problems.push('O CPF ou CNPJ do cliente é inválido.');

  const delivery = sale.fulfillment === 'delivery';
  if (model === 'nfe' || delivery) {
    const what = model === 'nfe' ? 'A NF-e' : 'A nota de uma venda com entrega';
    if (!document) problems.push(`${what} precisa do CPF ou CNPJ do cliente.`);
    if (!recipient?.name) problems.push(`${what} precisa do nome completo do cliente.`);
    if (!recipient?.address) problems.push(`${what} precisa do endereço completo do cliente.`);
  } else if (totalCents >= NFCE_IDENTIFICATION_THRESHOLD_CENTS && !document) {
    problems.push('Venda de R$ 10.000,00 ou mais precisa do CPF ou CNPJ do cliente na nota.');
  }

  const state = recipient?.address?.state;
  if (state && state !== settings.state) {
    if (model === 'nfce') {
      if (delivery) problems.push('Entrega em outro estado não sai em NFC-e: emita uma NF-e.');
    } else if (settings.regime === 'regime_normal' || settings.regime === 'simples_excesso') {
      problems.push(
        'Venda para outro estado fora do Simples Nacional exige o cálculo do DIFAL, que o Revendajá ainda não faz. Emita esta nota com o seu contador.',
      );
    }
  }
  return problems;
}

export function buildInvoicePayload(input: BuildInvoiceInput): BuildInvoiceResult {
  const { settings, sale, products, profiles, model, environment, recipient, now } = input;

  const totalCents = toCents(sale.total);
  if (totalCents <= 0) {
    return { ok: false, problems: ['Esta venda tem total R$ 0,00: não há valor para a nota.'] };
  }

  const lines = buildLines(sale, products);
  const discountCents = toCents(sale.discount);
  const grossCents = lines.reduce((acc, line) => acc + line.grossCents, 0);
  if (grossCents - discountCents !== totalCents) {
    return {
      ok: false,
      problems: [
        'A soma dos itens não fecha com o total da venda. Confira a venda antes de emitir.',
      ],
    };
  }

  const problems = new Set(recipientProblems(input, totalCents));
  const defaultProfile = profiles.find((profile) => profile.isDefault);
  const allowedIcms = icmsCodesFor(settings.regime);

  const resolved = lines.map((line) => {
    const product = line.storeProductId ? products.get(line.storeProductId) : undefined;
    const profile = profiles.find((p) => p.id === product?.profileId) ?? defaultProfile;
    if (!profile) {
      problems.add('Crie um grupo tributário padrão em Fiscal > Tributos.');
      return null;
    }
    if (line.grossCents <= 0) {
      problems.add(`"${line.name}" está com valor zero: brinde precisa de uma nota própria.`);
    }
    const ncm = product?.ncm ?? profile.ncm;
    if (!ncm) problems.add(`Informe o NCM de "${line.name}" em Fiscal > Tributos.`);
    const cest = product?.cest ?? profile.cest;
    if (ICMS_ST_CODES.has(profile.icmsCode) && !cest) {
      problems.add(`Informe o CEST de "${line.name}" (obrigatório com substituição tributária).`);
    }
    if (!allowedIcms.includes(profile.icmsCode)) {
      problems.add(
        `O grupo tributário "${profile.name}" usa o código de ICMS ${profile.icmsCode}, que não serve para o regime da sua empresa.`,
      );
    }
    return { line, product, profile, ncm, cest };
  });

  if (problems.size > 0) return { ok: false, problems: [...problems] };

  const state = recipient?.address?.state;
  const interstate = model === 'nfe' && state !== undefined && state !== settings.state;
  const discounts = allocate(
    discountCents,
    lines.map((line) => line.grossCents),
  );
  const withIbsCbs = settings.ibsCbsEnabled && settings.regime !== 'mei';
  const ibsCbs = { base: 0, state: 0, city: 0, cbs: 0 };

  const items = resolved.map((entry, index) => {
    const { line, product, profile, ncm, cest } = entry!;
    const itemDiscount = discounts[index]!;
    const netCents = line.grossCents - itemDiscount;
    const unitValue = Number((line.grossCents / 100 / line.quantity).toFixed(10));

    const item: Record<string, unknown> = {
      numero_item: index + 1,
      codigo_produto: line.storeProductId ?? `ITEM-${index + 1}`,
      descricao:
        environment === 'homologacao' && index === 0 ? HOMOLOGATION_ITEM : line.name.slice(0, 120),
      codigo_ncm: ncm,
      cfop: interstate ? profile.cfopInterstate : profile.cfop,
      unidade_comercial: profile.unit,
      unidade_tributavel: profile.unit,
      quantidade_comercial: line.quantity,
      quantidade_tributavel: line.quantity,
      valor_unitario_comercial: unitValue,
      valor_unitario_tributavel: unitValue,
      valor_bruto: fromCents(line.grossCents),
      inclui_no_total: 1,
      icms_origem: String(profile.origin),
      icms_situacao_tributaria: profile.icmsCode,
    };
    if (itemDiscount > 0) item.valor_desconto = fromCents(itemDiscount);
    if (cest) item.cest = cest;
    const gtin = product?.barCode ?? null;
    if (isValidGtin(gtin)) {
      item.codigo_barras_comercial = gtin;
      item.codigo_barras_tributavel = gtin;
    }

    let icmsCents = 0;
    if (profile.icmsCode === '00') {
      icmsCents = percentOf(netCents, profile.icmsRate);
      item.icms_modalidade_base_calculo = 3;
      item.icms_base_calculo = fromCents(netCents);
      item.icms_aliquota = profile.icmsRate;
      item.icms_valor = fromCents(icmsCents);
    }

    const pis = contributionFields('pis', profile.pisCode, profile.pisRate, netCents);
    const cofins = contributionFields('cofins', profile.cofinsCode, profile.cofinsRate, netCents);
    Object.assign(item, pis.fields, cofins.fields);

    if (withIbsCbs) {
      item.ibs_cbs_situacao_tributaria = profile.ibsCbsCode;
      item.ibs_cbs_classificacao_tributaria = profile.ibsCbsClass;
      // Só a tributação integral (CST 000) leva base e alíquotas; isenção e não incidência, não.
      if (profile.ibsCbsCode === '000') {
        const base = netCents - icmsCents - pis.valueCents - cofins.valueCents;
        const stateValue = percentOf(base, settings.ibsStateRate);
        const cityValue = percentOf(base, settings.ibsCityRate);
        const cbsValue = percentOf(base, settings.cbsRate);
        Object.assign(item, {
          ibs_cbs_base_calculo: fromCents(base),
          ibs_uf_aliquota: settings.ibsStateRate,
          ibs_uf_valor: fromCents(stateValue),
          ibs_mun_aliquota: settings.ibsCityRate,
          ibs_mun_valor: fromCents(cityValue),
          ibs_valor_total: fromCents(stateValue + cityValue),
          cbs_aliquota: settings.cbsRate,
          cbs_valor: fromCents(cbsValue),
        });
        ibsCbs.base += base;
        ibsCbs.state += stateValue;
        ibsCbs.city += cityValue;
        ibsCbs.cbs += cbsValue;
      }
    }
    return item;
  });

  const delivery = sale.fulfillment === 'delivery';
  const code = paymentCode(sale, settings);
  const payload: Record<string, unknown> = {
    cnpj_emitente: settings.cnpj,
    data_emissao: formatEmissionDate(now, settings.state),
    natureza_operacao: model === 'nfce' ? 'VENDA AO CONSUMIDOR' : 'Venda de mercadoria',
    presenca_comprador: model === 'nfce' ? (delivery ? 4 : 1) : sale.source === 'online' ? 2 : 1,
    modalidade_frete: delivery ? 0 : 9,
    local_destino: interstate ? 2 : 1,
    informacoes_adicionais_contribuinte: `Venda #${sale.number}`,
    items,
    formas_pagamento: [
      {
        forma_pagamento: code,
        valor_pagamento: fromCents(totalCents),
        // Maquininha avulsa: o pagamento não é integrado ao sistema.
        ...(code === '03' || code === '04' ? { tipo_integracao: '2' } : {}),
      },
    ],
  };

  if (model === 'nfe') {
    Object.assign(payload, { tipo_documento: 1, finalidade_emissao: 1, consumidor_final: 1 });
  }

  // Sem CPF/CNPJ a NFC-e sai sem o grupo de destinatário (a SEFAZ não aceita só o nome).
  if (recipient?.document) {
    payload[recipient.document.length === 11 ? 'cpf_destinatario' : 'cnpj_destinatario'] =
      recipient.document;
    payload.indicador_inscricao_estadual_destinatario = 9;
    if (recipient.name) {
      payload.nome_destinatario =
        environment === 'homologacao' ? HOMOLOGATION_RECIPIENT : recipient.name;
    }
    if (recipient.email) payload.email_destinatario = recipient.email;
    const address = recipient.address;
    if (address && (model === 'nfe' || delivery)) {
      Object.assign(payload, {
        logradouro_destinatario: address.street,
        numero_destinatario: address.number,
        bairro_destinatario: address.district,
        municipio_destinatario: address.city,
        uf_destinatario: address.state,
        cep_destinatario: address.zipCode,
        pais_destinatario: 'Brasil',
        ...(address.complement ? { complemento_destinatario: address.complement } : {}),
      });
    }
  }

  if (withIbsCbs && ibsCbs.base > 0) {
    Object.assign(payload, {
      ibs_cbs_base_calculo: fromCents(ibsCbs.base),
      ibs_uf_valor_total: fromCents(ibsCbs.state),
      ibs_mun_valor_total: fromCents(ibsCbs.city),
      ibs_valor_total: fromCents(ibsCbs.state + ibsCbs.city),
      cbs_valor_total: fromCents(ibsCbs.cbs),
    });
  }

  return { ok: true, payload };
}

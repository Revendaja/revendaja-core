import {
  allocate,
  buildInvoicePayload,
  formatEmissionDate,
  type BuildInvoiceInput,
} from '../fiscal.payload';
import type { Recipient } from '../fiscal.types';
import {
  PRODUCT_A,
  PRODUCT_B,
  buildProduct,
  buildProfile,
  buildSale,
  buildSettings,
} from './fiscal.fixtures';

const NOW = new Date('2026-12-16T15:30:00.000Z');
const CPF = '52998224725';

function input(overrides: Partial<BuildInvoiceInput> = {}): BuildInvoiceInput {
  return {
    settings: buildSettings(),
    sale: buildSale(),
    products: new Map([buildProduct(PRODUCT_A)]),
    profiles: [buildProfile()],
    model: 'nfce',
    environment: 'producao',
    recipient: null,
    now: NOW,
    ...overrides,
  };
}

function payloadOf(overrides: Partial<BuildInvoiceInput> = {}) {
  const result = buildInvoicePayload(input(overrides));
  if (!result.ok) throw new Error(`esperava uma nota, veio: ${result.problems.join(' | ')}`);
  return result.payload as Record<string, unknown> & {
    items: Record<string, unknown>[];
    formas_pagamento: Record<string, unknown>[];
  };
}

function problemsOf(overrides: Partial<BuildInvoiceInput>): string[] {
  const result = buildInvoicePayload(input(overrides));
  if (result.ok) throw new Error('esperava problemas, mas a nota foi montada');
  return result.problems;
}

const recipient = (state = 'RJ'): Recipient => ({
  document: CPF,
  name: 'Maria da Silva',
  address: {
    zipCode: '20040002',
    street: 'Rua do Ouvidor',
    number: '50',
    district: 'Centro',
    city: 'Rio de Janeiro',
    state,
  },
});

describe('allocate', () => {
  it.each([
    [1000, [1, 1, 1], [334, 333, 333]],
    [100, [3, 1], [75, 25]],
    [1, [1, 1], [1, 0]],
    [0, [5, 5], [0, 0]],
    [999, [0, 0], [500, 499]],
  ])('%i entre %p = %p', (total, weights, expected) => {
    expect(allocate(total, weights)).toEqual(expected);
  });

  it('nunca perde nem inventa centavo', () => {
    for (let total = 0; total < 500; total += 7) {
      const parts = allocate(total, [1299, 4590, 75, 3]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('formatEmissionDate', () => {
  it.each([
    ['RJ', '2026-12-16T12:30:00-03:00'],
    ['AM', '2026-12-16T11:30:00-04:00'],
    ['AC', '2026-12-16T10:30:00-05:00'],
  ])('usa o horário de %s', (uf, expected) => {
    expect(formatEmissionDate(NOW, uf)).toBe(expected);
  });
});

describe('NFC-e de balcão', () => {
  it('monta a nota de uma venda simples no Pix', () => {
    expect(payloadOf()).toEqual({
      cnpj_emitente: '11222333000181',
      data_emissao: '2026-12-16T12:30:00-03:00',
      natureza_operacao: 'VENDA AO CONSUMIDOR',
      presenca_comprador: 1,
      modalidade_frete: 9,
      local_destino: 1,
      informacoes_adicionais_contribuinte: 'Venda #42',
      items: [
        {
          numero_item: 1,
          codigo_produto: PRODUCT_A,
          descricao: 'Perfume Floral',
          codigo_ncm: '33030010',
          cfop: '5102',
          unidade_comercial: 'UN',
          unidade_tributavel: 'UN',
          quantidade_comercial: 2,
          quantidade_tributavel: 2,
          valor_unitario_comercial: 50,
          valor_unitario_tributavel: 50,
          valor_bruto: 100,
          inclui_no_total: 1,
          icms_origem: '0',
          icms_situacao_tributaria: '102',
          pis_situacao_tributaria: '49',
          pis_base_calculo: 0,
          pis_aliquota_porcentual: 0,
          pis_valor: 0,
          cofins_situacao_tributaria: '49',
          cofins_base_calculo: 0,
          cofins_aliquota_porcentual: 0,
          cofins_valor: 0,
        },
      ],
      formas_pagamento: [{ forma_pagamento: '20', valor_pagamento: 100 }],
    });
  });

  it.each([
    ['cash', null, '03', { forma_pagamento: '01', valor_pagamento: 100 }],
    ['card', 1, '04', { forma_pagamento: '04', valor_pagamento: 100, tipo_integracao: '2' }],
    ['card', 3, '04', { forma_pagamento: '03', valor_pagamento: 100, tipo_integracao: '2' }],
    ['on_account', null, '03', { forma_pagamento: '05', valor_pagamento: 100 }],
  ] as const)('pagamento %s em %s vez(es)', (paymentMethod, installments, cardCode, expected) => {
    const payload = payloadOf({
      settings: buildSettings({ cardPaymentCode: cardCode }),
      sale: buildSale({ paymentMethod, installments }),
    });
    expect(payload.formas_pagamento).toEqual([expected]);
  });

  it('com CPF leva o documento e o nome, sem endereço', () => {
    const payload = payloadOf({ recipient: recipient() });
    expect(payload.cpf_destinatario).toBe(CPF);
    expect(payload.nome_destinatario).toBe('Maria da Silva');
    expect(payload).not.toHaveProperty('logradouro_destinatario');
  });

  it('com CNPJ usa o campo de CNPJ', () => {
    const payload = payloadOf({ recipient: { document: '12ABC34501DE35' } });
    expect(payload.cnpj_destinatario).toBe('12ABC34501DE35');
    expect(payload).not.toHaveProperty('cpf_destinatario');
  });

  it('só o nome, sem documento, não cria destinatário', () => {
    const payload = payloadOf({ recipient: { name: 'Maria' } });
    expect(payload).not.toHaveProperty('nome_destinatario');
  });

  it('inclui o GTIN só quando o código de barras é um GTIN válido', () => {
    const valid = payloadOf({
      products: new Map([buildProduct(PRODUCT_A, { barCode: '4006381333931' })]),
    });
    expect(valid.items[0]!.codigo_barras_comercial).toBe('4006381333931');

    const invalid = payloadOf({
      products: new Map([buildProduct(PRODUCT_A, { barCode: '4006381333932' })]),
    });
    expect(invalid.items[0]).not.toHaveProperty('codigo_barras_comercial');
  });
});

describe('desconto e kits', () => {
  it('rateia o cupom entre os itens e fecha no total da venda', () => {
    const payload = payloadOf({
      sale: buildSale({
        total: 89.99,
        discount: 10.01,
        items: [
          {
            storeProductId: PRODUCT_A,
            name: 'Perfume',
            quantity: 1,
            unitPrice: 66.67,
            components: [],
          },
          {
            storeProductId: PRODUCT_B,
            name: 'Batom',
            quantity: 1,
            unitPrice: 33.33,
            components: [],
          },
        ],
      }),
    });
    const net = payload.items.reduce(
      (sum, item) =>
        sum +
        Math.round(((item.valor_bruto as number) - ((item.valor_desconto as number) ?? 0)) * 100),
      0,
    );
    expect(net).toBe(8999);
    expect(payload.formas_pagamento[0]!.valor_pagamento).toBe(89.99);
  });

  it('abre o kit nos produtos que o compõem, rateando pelo preço de cada um', () => {
    const payload = payloadOf({
      sale: buildSale({
        total: 120,
        items: [
          {
            storeProductId: 'kit-1',
            name: 'Cesta de Natal',
            quantity: 1,
            unitPrice: 120,
            components: [
              { storeProductId: PRODUCT_A, name: 'Perfume', quantity: 1 },
              { storeProductId: PRODUCT_B, name: 'Batom', quantity: 2 },
            ],
          },
        ],
      }),
      products: new Map([
        buildProduct(PRODUCT_A, { price: 100 }),
        buildProduct(PRODUCT_B, { price: 25, ncm: '33041000' }),
      ]),
    });
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0]).toMatchObject({ descricao: 'Perfume', valor_bruto: 80 });
    expect(payload.items[1]).toMatchObject({
      descricao: 'Batom',
      codigo_ncm: '33041000',
      quantidade_comercial: 2,
      valor_bruto: 40,
      valor_unitario_comercial: 20,
    });
  });

  it('recusa quando os itens não fecham com o total', () => {
    expect(problemsOf({ sale: buildSale({ total: 99 }) })).toEqual([
      expect.stringContaining('não fecha com o total'),
    ]);
  });

  it('recusa venda de total zero', () => {
    expect(problemsOf({ sale: buildSale({ total: 0, discount: 100 }) })).toEqual([
      expect.stringContaining('R$ 0,00'),
    ]);
  });
});

describe('o que falta para emitir', () => {
  it('sem grupo tributário padrão', () => {
    expect(problemsOf({ profiles: [] })).toEqual([
      'Crie um grupo tributário padrão em Fiscal > Tributos.',
    ]);
  });

  it('produto sem NCM diz qual produto', () => {
    expect(problemsOf({ profiles: [buildProfile({ ncm: null })] })).toEqual([
      'Informe o NCM de "Perfume Floral" em Fiscal > Tributos.',
    ]);
  });

  it('o NCM do produto vale por cima do NCM do grupo', () => {
    const payload = payloadOf({
      products: new Map([buildProduct(PRODUCT_A, { ncm: '33049910' })]),
    });
    expect(payload.items[0]!.codigo_ncm).toBe('33049910');
  });

  it('usa o grupo do produto quando ele tem um', () => {
    const payload = payloadOf({
      settings: buildSettings(),
      products: new Map([buildProduct(PRODUCT_A, { profileId: 'st' })]),
      profiles: [
        buildProfile(),
        buildProfile({
          id: 'st',
          isDefault: false,
          icmsCode: '500',
          cfop: '5405',
          cest: '2000700',
        }),
      ],
    });
    expect(payload.items[0]).toMatchObject({
      cfop: '5405',
      icms_situacao_tributaria: '500',
      cest: '2000700',
    });
  });

  it('substituição tributária sem CEST', () => {
    expect(problemsOf({ profiles: [buildProfile({ icmsCode: '500', cfop: '5405' })] })).toEqual([
      expect.stringContaining('CEST'),
    ]);
  });

  it('código de ICMS que não serve para o regime', () => {
    expect(problemsOf({ settings: buildSettings({ regime: 'regime_normal' }) })).toEqual([
      expect.stringContaining('não serve para o regime'),
    ]);
  });

  it('venda de R$ 10 mil sem CPF', () => {
    expect(
      problemsOf({
        sale: buildSale({
          total: 10_000,
          items: [
            {
              storeProductId: PRODUCT_A,
              name: 'Lote',
              quantity: 100,
              unitPrice: 100,
              components: [],
            },
          ],
        }),
      }),
    ).toEqual(['Venda de R$ 10.000,00 ou mais precisa do CPF ou CNPJ do cliente na nota.']);
  });

  it('CPF com dígito errado', () => {
    expect(problemsOf({ recipient: { document: '52998224724' } })).toEqual([
      'O CPF ou CNPJ do cliente é inválido.',
    ]);
  });

  it('entrega sem os dados do cliente lista tudo de uma vez', () => {
    expect(problemsOf({ sale: buildSale({ fulfillment: 'delivery' }) })).toEqual([
      'A nota de uma venda com entrega precisa do CPF ou CNPJ do cliente.',
      'A nota de uma venda com entrega precisa do nome completo do cliente.',
      'A nota de uma venda com entrega precisa do endereço completo do cliente.',
    ]);
  });

  it('entrega em outro estado não sai em NFC-e', () => {
    expect(
      problemsOf({ sale: buildSale({ fulfillment: 'delivery' }), recipient: recipient('SP') }),
    ).toEqual(['Entrega em outro estado não sai em NFC-e: emita uma NF-e.']);
  });

  it('item com valor zero', () => {
    expect(
      problemsOf({
        sale: buildSale({
          items: [
            {
              storeProductId: PRODUCT_A,
              name: 'Perfume',
              quantity: 2,
              unitPrice: 50,
              components: [],
            },
            {
              storeProductId: PRODUCT_A,
              name: 'Amostra',
              quantity: 1,
              unitPrice: 0,
              components: [],
            },
          ],
        }),
      }),
    ).toEqual([expect.stringContaining('valor zero')]);
  });
});

describe('NFC-e com entrega', () => {
  it('marca entrega em domicílio e leva o endereço', () => {
    const payload = payloadOf({
      sale: buildSale({ fulfillment: 'delivery', source: 'online' }),
      recipient: recipient(),
    });
    expect(payload).toMatchObject({
      presenca_comprador: 4,
      modalidade_frete: 0,
      logradouro_destinatario: 'Rua do Ouvidor',
      uf_destinatario: 'RJ',
      cep_destinatario: '20040002',
    });
  });
});

describe('NF-e', () => {
  it('exige documento, nome e endereço', () => {
    expect(problemsOf({ model: 'nfe' })).toHaveLength(3);
  });

  it('dentro do estado', () => {
    expect(payloadOf({ model: 'nfe', recipient: recipient() })).toMatchObject({
      natureza_operacao: 'Venda de mercadoria',
      tipo_documento: 1,
      finalidade_emissao: 1,
      consumidor_final: 1,
      local_destino: 1,
      indicador_inscricao_estadual_destinatario: 9,
    });
  });

  it('para outro estado no Simples usa o CFOP interestadual', () => {
    const payload = payloadOf({ model: 'nfe', recipient: recipient('SP') });
    expect(payload.local_destino).toBe(2);
    expect(payload.items[0]!.cfop).toBe('6108');
  });

  it('para outro estado no regime normal é recusada por causa do DIFAL', () => {
    expect(
      problemsOf({
        model: 'nfe',
        recipient: recipient('SP'),
        settings: buildSettings({ regime: 'regime_normal' }),
        profiles: [buildProfile({ icmsCode: '40' })],
      }),
    ).toEqual([expect.stringContaining('DIFAL')]);
  });

  it('pedido da vitrine sai como operação pela internet', () => {
    const payload = payloadOf({
      model: 'nfe',
      recipient: recipient(),
      sale: buildSale({ source: 'online', fulfillment: 'pickup' }),
    });
    expect(payload.presenca_comprador).toBe(2);
  });
});

describe('impostos', () => {
  const normal = buildSettings({ regime: 'regime_normal' });

  it('CST 00 calcula o ICMS sobre o valor já com desconto', () => {
    const payload = payloadOf({
      settings: normal,
      sale: buildSale({ total: 90, discount: 10 }),
      profiles: [buildProfile({ icmsCode: '00', icmsRate: 20 })],
    });
    expect(payload.items[0]).toMatchObject({
      icms_modalidade_base_calculo: 3,
      icms_base_calculo: 90,
      icms_aliquota: 20,
      icms_valor: 18,
    });
  });

  it('PIS e COFINS com alíquota', () => {
    const payload = payloadOf({
      profiles: [buildProfile({ pisCode: '01', pisRate: 0.65, cofinsCode: '01', cofinsRate: 3 })],
    });
    expect(payload.items[0]).toMatchObject({
      pis_base_calculo: 100,
      pis_valor: 0.65,
      cofins_base_calculo: 100,
      cofins_valor: 3,
    });
  });

  it('monofásico vai só com o CST', () => {
    const payload = payloadOf({ profiles: [buildProfile({ pisCode: '04', cofinsCode: '04' })] });
    expect(payload.items[0]!.pis_situacao_tributaria).toBe('04');
    expect(payload.items[0]).not.toHaveProperty('pis_valor');
    expect(payload.items[0]).not.toHaveProperty('cofins_valor');
  });
});

describe('IBS e CBS', () => {
  const settings = buildSettings({ ibsCbsEnabled: true });

  it('desligado, nenhum campo da reforma vai na nota', () => {
    const keys = Object.keys(payloadOf().items[0]!);
    expect(keys.filter((key) => /^(ibs|cbs)/.test(key))).toEqual([]);
  });

  it('ligado, leva base, alíquotas, valores e os totais', () => {
    const payload = payloadOf({ settings });
    expect(payload.items[0]).toMatchObject({
      ibs_cbs_situacao_tributaria: '000',
      ibs_cbs_classificacao_tributaria: '000001',
      ibs_cbs_base_calculo: 100,
      ibs_uf_aliquota: 0.1,
      ibs_uf_valor: 0.1,
      ibs_mun_valor: 0,
      cbs_aliquota: 0.9,
      cbs_valor: 0.9,
    });
    expect(payload).toMatchObject({
      ibs_cbs_base_calculo: 100,
      ibs_valor_total: 0.1,
      cbs_valor_total: 0.9,
    });
  });

  it('a base desconta ICMS, PIS e COFINS', () => {
    const payload = payloadOf({
      settings: buildSettings({ ibsCbsEnabled: true, regime: 'regime_normal' }),
      profiles: [
        buildProfile({
          icmsCode: '00',
          icmsRate: 20,
          pisCode: '01',
          pisRate: 0.65,
          cofinsCode: '01',
          cofinsRate: 3,
        }),
      ],
    });
    expect(payload.items[0]!.ibs_cbs_base_calculo).toBe(76.35);
  });

  it('CST diferente de 000 vai sem valores', () => {
    const payload = payloadOf({
      settings,
      profiles: [buildProfile({ ibsCbsCode: '410', ibsCbsClass: '410999' })],
    });
    expect(payload.items[0]!.ibs_cbs_situacao_tributaria).toBe('410');
    expect(payload.items[0]).not.toHaveProperty('cbs_valor');
    expect(payload).not.toHaveProperty('cbs_valor_total');
  });

  it('MEI não preenche o grupo, mesmo com a opção ligada', () => {
    const payload = payloadOf({ settings: buildSettings({ ibsCbsEnabled: true, regime: 'mei' }) });
    expect(payload.items[0]).not.toHaveProperty('ibs_cbs_situacao_tributaria');
  });
});

describe('homologação', () => {
  it('usa os textos de "sem valor fiscal" no primeiro item e no destinatário', () => {
    const payload = payloadOf({ environment: 'homologacao', recipient: recipient() });
    expect(payload.items[0]!.descricao).toBe(
      'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL',
    );
    expect(payload.nome_destinatario).toBe(
      'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL',
    );
  });
});

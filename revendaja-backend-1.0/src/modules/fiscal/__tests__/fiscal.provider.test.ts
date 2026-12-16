import { createFocusProvider, type CompanyRegistration } from '../fiscal.provider';

const URLS = { producao: 'https://prod.emissor.test', homologacao: 'https://hom.emissor.test' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function build(...responses: (Response | Error)[]) {
  const fetchFn = jest.fn();
  for (const response of responses) {
    if (response instanceof Error) fetchFn.mockRejectedValueOnce(response);
    else fetchFn.mockResolvedValueOnce(response);
  }
  const provider = createFocusProvider({
    masterToken: 'token-mestre',
    urls: URLS,
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  const call = (index: number) => {
    const [url, init] = fetchFn.mock.calls[index] as [string, RequestInit];
    return {
      url,
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    };
  };
  return { provider, fetchFn, call };
}

describe('emit', () => {
  it('manda a nota com a referência e o token da empresa', async () => {
    const { provider, call } = build(
      json(201, {
        status: 'autorizado',
        status_sefaz: '100',
        mensagem_sefaz: 'Autorizado',
        chave_nfe: 'NFe3326121122',
        numero: '7',
        serie: '1',
        caminho_danfe: '/notas/d.html',
        caminho_xml_nota_fiscal: '/arquivos/n.xml',
      }),
    );
    const result = await provider.emit('homologacao', 'tok', 'nfce', 'ref-1', { items: [] });

    expect(call(0)).toEqual({
      url: 'https://hom.emissor.test/v2/nfce?ref=ref-1',
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from('tok:').toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: { items: [] },
    });
    expect(result).toEqual({
      status: 'authorized',
      message: 'Autorizado',
      sefazStatus: '100',
      accessKey: '3326121122',
      number: '7',
      series: '1',
      danfePath: '/notas/d.html',
      xmlPath: '/arquivos/n.xml',
      cancelXmlPath: null,
    });
  });

  it('HTTP 201 com erro_autorizacao é uma recusa, não um sucesso', async () => {
    const { provider } = build(
      json(201, { status: 'erro_autorizacao', status_sefaz: '704', mensagem_sefaz: 'Rejeição' }),
    );
    await expect(provider.emit('producao', 't', 'nfce', 'r', {})).resolves.toMatchObject({
      status: 'rejected',
      message: 'Rejeição',
    });
  });

  it.each([
    ['processando_autorizacao', 'processing'],
    ['denegado', 'denied'],
    ['um_status_novo', 'processing'],
  ])('%s vira %s', async (remote, expected) => {
    const { provider } = build(json(202, { status: remote }));
    await expect(provider.emit('producao', 't', 'nfe', 'r', {})).resolves.toMatchObject({
      status: expected,
    });
  });

  it.each([
    [500, {}, 'unavailable'],
    [429, {}, 'unavailable'],
    [422, { codigo: 'already_processed', mensagem: 'já autorizada' }, 'in_progress'],
    [422, { codigo: 'pending_operation', mensagem: 'em processamento' }, 'in_progress'],
    [422, { codigo: 'permissao_negada', mensagem: 'CNPJ não autorizado' }, 'auth'],
    [403, {}, 'auth'],
    [422, { codigo: 'erro_validacao_schema', mensagem: 'data_emissao vazio' }, 'invalid'],
    [400, { codigo: 'requisicao_invalida' }, 'invalid'],
  ])('HTTP %i %p vira %s', async (status, body, kind) => {
    const { provider } = build(json(status, body));
    await expect(provider.emit('producao', 't', 'nfce', 'r', {})).rejects.toMatchObject({ kind });
  });

  it('401 em HTML também é erro de acesso', async () => {
    const { provider } = build(new Response('HTTP Basic: Access denied', { status: 401 }));
    await expect(provider.emit('producao', 't', 'nfce', 'r', {})).rejects.toMatchObject({
      kind: 'auth',
    });
  });

  it('queda de rede vira unavailable, sem vazar o erro original', async () => {
    const { provider } = build(new Error('connect ECONNRESET token-secreto'));
    await expect(provider.emit('producao', 't', 'nfce', 'r', {})).rejects.toMatchObject({
      kind: 'unavailable',
      message: 'O emissor de notas não respondeu.',
    });
  });

  it('junta a mensagem e os erros por campo', async () => {
    const { provider } = build(
      json(422, {
        codigo: 'erro_validacao_schema',
        mensagem: 'Erro de validação',
        erros: [{ mensagem: 'NCM inválido', campo: 'codigo_ncm' }],
      }),
    );
    await expect(provider.emit('producao', 't', 'nfce', 'r', {})).rejects.toMatchObject({
      message: 'Erro de validação — NCM inválido',
    });
  });
});

describe('find', () => {
  it('404 = o emissor não conhece a referência', async () => {
    const { provider, call } = build(json(404, { codigo: 'nfce_nao_encontrada' }));
    await expect(provider.find('producao', 't', 'nfce', 'ref 1')).resolves.toBeNull();
    expect(call(0).url).toBe('https://prod.emissor.test/v2/nfce/ref%201');
  });
});

describe('cancel, correct e inutilização', () => {
  it('cancelamento manda a justificativa', async () => {
    const { provider, call } = build(
      json(200, { status: 'cancelado', caminho_xml_cancelamento: '/arquivos/c.xml' }),
    );
    await expect(
      provider.cancel('producao', 't', 'nfe', 'r', 'motivo longo o bastante'),
    ).resolves.toEqual({
      cancelXmlPath: '/arquivos/c.xml',
    });
    expect(call(0)).toMatchObject({
      method: 'DELETE',
      body: { justificativa: 'motivo longo o bastante' },
    });
  });

  it('erro_cancelamento com HTTP 200 é uma recusa', async () => {
    const { provider } = build(
      json(200, { status: 'erro_cancelamento', mensagem_sefaz: 'Prazo excedido' }),
    );
    await expect(provider.cancel('producao', 't', 'nfe', 'r', 'x')).rejects.toMatchObject({
      kind: 'invalid',
      message: 'Prazo excedido',
    });
  });

  it('carta de correção', async () => {
    const { provider, call } = build(json(200, { status: 'autorizado', numero_carta_correcao: 2 }));
    await expect(provider.correct('producao', 't', 'r', 'texto')).resolves.toEqual({ number: 2 });
    expect(call(0)).toMatchObject({
      url: 'https://prod.emissor.test/v2/nfe/r/carta_correcao',
      body: { correcao: 'texto' },
    });
  });

  it('inutilização', async () => {
    const { provider, call } = build(
      json(200, { status: 'autorizado', mensagem_sefaz: 'Inutilizacao homologada' }),
    );
    await provider.invalidateNumbers('producao', 't', 'nfce', {
      cnpj: '11222333000181',
      series: '1',
      from: 5,
      to: 9,
      reason: 'quebra de sequencia',
    });
    expect(call(0)).toMatchObject({
      url: 'https://prod.emissor.test/v2/nfce/inutilizacao',
      body: {
        cnpj: '11222333000181',
        serie: '1',
        numero_inicial: 5,
        numero_final: 9,
        justificativa: 'quebra de sequencia',
      },
    });
  });
});

describe('download', () => {
  it('busca o arquivo no host do emissor', async () => {
    const { provider, call } = build(
      new Response('<xml/>', { status: 200, headers: { 'content-type': 'application/xml' } }),
    );
    const file = await provider.download('producao', 't', '/arquivos/n.xml');
    expect(file.body.toString()).toBe('<xml/>');
    expect(call(0).url).toBe('https://prod.emissor.test/arquivos/n.xml');
  });

  it.each(['//outro.example/x', 'https://outro.example/x', '/\\outro.example/x', 'x.xml'])(
    'recusa o caminho %s sem fazer a chamada',
    async (path) => {
      const { provider, fetchFn } = build();
      await expect(provider.download('producao', 't', path)).rejects.toMatchObject({
        kind: 'invalid',
      });
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );
});

describe('registerCompany', () => {
  const input: CompanyRegistration = {
    company: {
      cnpj: '11222333000181',
      legalName: 'Ana Souza Cosmeticos LTDA',
      tradeName: null,
      stateRegistration: '123456789',
      regime: 'mei',
      email: null,
      phone: null,
      zipCode: '20040002',
      street: 'Rua A',
      number: '10',
      complement: null,
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
    },
    certificate: { base64: 'abc', password: 'senha' },
    cscProduction: { id: '000001', code: 'CSC-PROD' },
    numbering: { nfce: { series: '2', nextNumber: 150 } },
  };
  const created = {
    id: 7,
    token_producao: 'tp',
    token_homologacao: 'th',
    certificado_valido_ate: '2027-10-01T15:03:25-03:00',
  };

  it('cria a empresa quando o CNPJ ainda não está na conta', async () => {
    const { provider, call } = build(json(200, []), json(200, created));
    await expect(provider.registerCompany(input, null)).resolves.toEqual({
      id: 7,
      tokenProduction: 'tp',
      tokenHomologation: 'th',
      certificateExpiresAt: new Date('2027-10-01T15:03:25-03:00'),
    });
    expect(call(0).url).toBe('https://prod.emissor.test/v2/empresas?cnpj=11222333000181');
    expect(call(1)).toMatchObject({
      url: 'https://prod.emissor.test/v2/empresas',
      method: 'POST',
      body: {
        cnpj: '11222333000181',
        regime_tributario: 4,
        habilita_nfce: true,
        habilita_nfe: true,
        certificado_especifico: true,
        arquivo_certificado_base64: 'abc',
        senha_certificado: 'senha',
        csc_nfce_producao: 'CSC-PROD',
        id_token_nfce_producao: '000001',
        serie_nfce_producao: '2',
        proximo_numero_nfce_producao: '150',
      },
    });
  });

  it('atualiza a empresa que já existe na conta', async () => {
    const { provider, call } = build(json(200, [{ id: 7 }]), json(200, created));
    await provider.registerCompany(input, null);
    expect(call(1)).toMatchObject({
      url: 'https://prod.emissor.test/v2/empresas/7',
      method: 'PUT',
    });
  });

  it('com o id conhecido vai direto ao PUT', async () => {
    const { provider, call, fetchFn } = build(json(200, created));
    await provider.registerCompany({ company: input.company }, 7);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(call(0).method).toBe('PUT');
    expect(call(0).body).not.toHaveProperty('arquivo_certificado_base64');
  });

  it('certificado recusado devolve o motivo', async () => {
    const { provider } = build(
      json(200, []),
      json(422, {
        codigo: 'erro_validacao',
        mensagem: 'Erro de validação',
        erros: [{ mensagem: 'Certificado expirado', campo: 'arquivo_certificado_base64' }],
      }),
    );
    await expect(provider.registerCompany(input, null)).rejects.toMatchObject({
      kind: 'invalid',
      message: 'Erro de validação — Certificado expirado',
    });
  });

  it('token da conta recusado é erro nosso', async () => {
    const { provider } = build(new Response('HTTP Basic: Access denied', { status: 401 }));
    await expect(provider.registerCompany(input, null)).rejects.toMatchObject({ kind: 'auth' });
  });
});

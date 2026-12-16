import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as api from '@/lib/api/admin';
import type { AdminCosts, CostService } from '@/lib/api/admin';
import { ApiError } from '@/lib/api/errors';
import { renderWithQuery } from '@/test/utils';
import AdminSpendingPage from './page';

vi.mock('@/lib/api/admin');

function service(overrides: Partial<CostService> = {}): CostService {
  return {
    id: 'neon',
    name: 'Banco de dados (Neon)',
    kind: 'estimated',
    status: 'ok',
    error: null,
    spentBrl: 62.1,
    forecastBrl: 124.2,
    limitBrl: 200,
    level: 'ok',
    lines: [{ label: 'Banco ligado: 100 horas de computação', brl: 57.24 }],
    warnings: [],
    ...overrides,
  };
}

function costs(overrides: Partial<AdminCosts> = {}): AdminCosts {
  return {
    generatedAt: '2026-12-16T12:00:00.000Z',
    month: '2026-12',
    settings: { usdBrl: 5.4, limits: { total: 500, neon: 200, fly: null, upstash: null, s3: null, openai: null } },
    services: [service()],
    total: { spentBrl: 62.1, forecastBrl: 124.2, limitBrl: 500, level: 'ok', missing: [] },
    recipients: ['ana@exemplo.test'],
    ...overrides,
  };
}

function show(data: AdminCosts = costs()) {
  vi.mocked(api.getAdminCosts).mockResolvedValue(data);
  return renderWithQuery(<AdminSpendingPage />);
}

describe('página Gastos', () => {
  it('mostra a previsão, o gasto até agora e quanto sobra até o limite', async () => {
    show();
    expect(await screen.findByTestId('total-forecast')).toHaveTextContent('R$ 124,20');
    expect(screen.getByTestId('total-spent')).toHaveTextContent('R$ 62,10');
    expect(screen.getByText(/sobram R\$\s375,80 até o seu limite/)).toBeInTheDocument();
  });

  it('avisa quando o mês vai fechar acima do limite', async () => {
    show(costs({ total: { spentBrl: 320, forecastBrl: 640, limitBrl: 500, level: 'forecast', missing: [] } }));
    expect(await screen.findByText(/o mês fecha R\$\s140,00 acima do seu limite/)).toBeInTheDocument();
  });

  it('avisa quando já passou', async () => {
    show(costs({ total: { spentBrl: 530, forecastBrl: 900, limitBrl: 500, level: 'over', missing: [] } }));
    expect(await screen.findByText(/já passou do limite em R\$\s30,00/)).toBeInTheDocument();
  });

  it('mostra para onde foi o dinheiro de cada serviço', async () => {
    show();
    const card = within(await screen.findByRole('region', { name: 'Banco de dados (Neon)' }));
    expect(card.getByText('Banco ligado: 100 horas de computação')).toBeInTheDocument();
    expect(card.getByText('dentro do limite')).toBeInTheDocument();
  });

  it('serviço sem chave ensina como conectar, e o total diz que ele está fora', async () => {
    show(
      costs({
        services: [service({ id: 'fly', name: 'Servidor (Fly.io)', status: 'not_configured', spentBrl: null, forecastBrl: null, level: 'none', lines: [] })],
        total: { spentBrl: 0, forecastBrl: 0, limitBrl: null, level: 'none', missing: ['Servidor (Fly.io)'] },
      }),
    );
    expect(await screen.findByText('não conectado')).toBeInTheDocument();
    expect(screen.getByText(/MONITOR_FLY_TOKEN/)).toBeInTheDocument();
    expect(screen.getByText(/Ainda fora desta soma: Servidor \(Fly.io\)/)).toBeInTheDocument();
  });

  it('mostra o motivo quando um serviço não pôde ser lido', async () => {
    show(costs({ services: [service({ status: 'error', error: 'O Neon recusou a chave.', spentBrl: null, forecastBrl: null, level: 'none', lines: [] })] }));
    expect(await screen.findByText('O Neon recusou a chave.')).toBeInTheDocument();
  });

  it('o botão Atualizar pede uma leitura nova', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(api.getAdminCosts).toHaveBeenCalledWith(true));
  });

  it('salva os limites em reais, com campo em branco valendo "sem limite"', async () => {
    vi.mocked(api.updateAdminCostSettings).mockResolvedValue(costs());
    show();

    const neon = await screen.findByLabelText('Limite de Banco de dados (Neon)');
    await userEvent.clear(neon);
    await userEvent.type(neon, '1.500,50');
    await userEvent.clear(screen.getByLabelText('Limite de Tudo somado'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(api.updateAdminCostSettings).toHaveBeenCalledWith(
        { usdBrl: 5.4, limits: { total: null, neon: 1500.5, fly: null, upstash: null, s3: null, openai: null } },
        expect.anything(),
      ),
    );
  });

  it('não envia um limite que não é número', async () => {
    show();
    await userEvent.type(await screen.findByLabelText('Limite de Servidor (Fly.io)'), 'muito');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Confira o limite de "Servidor (Fly.io)"');
    expect(api.updateAdminCostSettings).not.toHaveBeenCalled();
  });

  it('diz para quem os avisos vão', async () => {
    show();
    expect(await screen.findByText(/Os avisos vão para ana@exemplo.test/)).toBeInTheDocument();
  });

  it('falha ao carregar mostra o erro e o botão de tentar de novo', async () => {
    vi.mocked(api.getAdminCosts).mockRejectedValue(new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Erro interno do servidor.'));
    renderWithQuery(<AdminSpendingPage />);
    expect(await screen.findByText('Erro interno do servidor.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

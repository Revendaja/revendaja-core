import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Features } from './Features';

const tab = (name: string) => screen.getByRole('tab', { name });

describe('Features', () => {
  it('começa no catálogo e troca de aba ao clicar', () => {
    render(<Features />);
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(tab('Catálogo pronto').getAttribute('aria-selected')).toBe('true');

    fireEvent.click(tab('Relatórios'));

    expect(tab('Relatórios').getAttribute('aria-selected')).toBe('true');
    expect(tab('Catálogo pronto').getAttribute('aria-selected')).toBe('false');
    expect(document.getElementById('painel-relatorios')?.className).toContain('lp-tab');
  });

  it('navega pelas setas do teclado, dando a volta', () => {
    render(<Features />);

    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });

    expect(tab('App e site').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('App e site'));
  });

  it('leva ao cadastro, ou ao app para quem já entrou', () => {
    const { unmount } = render(<Features />);
    expect(screen.getAllByRole('link', { name: 'Criar conta grátis' })[0].getAttribute('href')).toBe('/register');
    unmount();

    render(<Features appHref="/dashboard" />);
    expect(screen.getAllByRole('link', { name: 'Ir para o painel' })[0].getAttribute('href')).toBe('/dashboard');
  });

  it('no celular, abre o texto do item tocado e troca a tela abaixo da lista', () => {
    render(<Features />);
    const item = (name: string) => screen.getByRole('button', { name });
    expect(item('Catálogo pronto').getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(item('Cestas e kits'));

    expect(item('Cestas e kits').getAttribute('aria-expanded')).toBe('true');
    expect(item('Catálogo pronto').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByRole('img', { name: /Cadastro de uma cesta/ }).length).toBeGreaterThan(0);
  });
});

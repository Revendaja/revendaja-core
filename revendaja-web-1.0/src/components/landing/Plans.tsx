import type { CSSProperties } from 'react';
import Link from 'next/link';
import { PLANS } from '@/lib/data/plans';
import type { StorePlanId } from '@/lib/api/types';
import { LandingIcon } from './icons';
import { RollingNumber } from './RollingNumber';

// O que cada plano libera, como o backend aplica (store.plans.ts e ai.limits.ts). Nome e preço vêm de PLANS.
const CARDS: Record<StorePlanId, { features: string[]; name: string; button: string; check: string }> = {
  free: {
    features: [
      'Até 30 produtos',
      'Catálogo pronto das marcas',
      'Vitrine online própria',
      'Controle de vendas e cupons',
      'Assistente de IA: 15 mensagens por mês, texto ou voz',
    ],
    name: 'text-ink-500',
    button: 'bg-ink-50 text-ink-900 hover:bg-ink-100',
    check: 'text-ink-400',
  },
  starter: {
    features: [
      'Tudo do Gratuito',
      'Até 200 produtos',
      'Cadastro manual, cestas e kits',
      'Categorias e preço promocional',
      'Relatório dos produtos mais vendidos',
      'Assistente de IA: 150 mensagens por mês',
    ],
    name: 'text-primary-600',
    button: 'bg-primary-100 text-primary-800 hover:bg-primary-200',
    check: 'text-primary-500',
  },
  premium: {
    features: [
      'Tudo do Inicial',
      'Produtos ilimitados',
      'Relatórios de produtos parados e marcas mais vendidas',
      'Vitrine sem a marca Revendaja',
      'Assistente de IA: 500 mensagens por mês',
      'Suporte prioritário no WhatsApp',
    ],
    name: 'text-white',
    button: 'lp-btn-primary',
    check: 'text-primary-400',
  },
};

export function Plans() {
  return (
    <section id="planos" className="lp-backdrop overflow-clip bg-ink-50 px-6 py-24 text-ink-900 md:py-32">
      <div className="mx-auto max-w-5xl">
        <div data-reveal="heading" className="flex flex-col items-center text-center">
          <h2 className="lp-h-title text-balance text-[clamp(1.875rem,9vw,2.25rem)] font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Comece de graça.
          </h2>
          <p className="lp-h-text mt-4 max-w-sm text-sm leading-6 text-ink-600">
            Você só paga se precisar de mais, e pode trocar de plano quando quiser dentro do app.
          </p>
        </div>

        <div className="-mx-6 mt-8 flex snap-x snap-mandatory scroll-px-6 gap-4 overflow-x-auto px-6 py-4 [scrollbar-width:none] md:mt-12 lg:mx-0 lg:grid lg:grid-cols-3 lg:items-stretch lg:overflow-visible lg:px-0">
          {PLANS.map((plan, index) => {
            const card = CARDS[plan.id];
            return (
              <article
                key={plan.id}
                data-reveal="card"
                style={{ '--i': index } as CSSProperties}
                className={`lp-card flex w-[82%] max-w-sm shrink-0 snap-start flex-col rounded-2xl p-7 sm:p-8 lg:w-auto lg:max-w-none ${
                  plan.highlight
                    ? 'bg-ink-900 text-white shadow-[0_28px_56px_-24px_rgb(255_107_0/0.55)] ring-1 ring-primary-500/60'
                    : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <h3 className={`text-lg font-semibold ${card.name}`}>{plan.name}</h3>
                  {plan.highlight && (
                    <span className="rounded-md bg-primary-500 px-2 py-0.5 text-xs font-semibold text-white">
                      Mais completo
                    </span>
                  )}
                </div>

                <p className="mt-1 flex items-center gap-2.5">
                  <span className="text-4xl font-bold tracking-tight"><RollingNumber value={plan.priceLabel} /></span>
                  {plan.billingLabel && (
                    <span className={`text-xs leading-tight ${plan.highlight ? 'text-white/60' : 'text-ink-500'}`}>por mês</span>
                  )}
                </p>

                <Link href="/register" className={`lp-btn mt-5 h-11 w-full ${card.button}`}>
                  {plan.id === 'free' ? 'Criar conta grátis' : `Começar com o ${plan.name}`}
                </Link>

                <ul className="mt-7 flex flex-col gap-3.5">
                  {card.features.map((feature, row) => (
                    <li
                      key={feature}
                      style={{ '--j': row } as CSSProperties}
                      className={`lp-cascade flex items-start gap-3 text-sm leading-5 ${plan.highlight ? 'text-white/85' : 'text-ink-800'}`}
                    >
                      <LandingIcon name="check" className={`mt-0.5 h-4 w-4 shrink-0 ${card.check}`} />
                      {feature}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

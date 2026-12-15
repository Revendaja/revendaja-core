'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { LandingIcon } from './icons';
import { AssistantDemo, CatalogDemo, DevicesDemo, KitsDemo, OffersDemo, ReportsDemo } from './FeatureDemos';

type Feature = {
  id: string;
  tab: string;
  title: string;
  text: string;
  points: string[];
  // Restrições de plano: espelham STORE_PLAN_LIMITS (ver lib/data/plans.ts).
  plan?: string;
  Demo: () => React.ReactNode;
  demoLabel: string;
};

const FEATURES: Feature[] = [
  {
    id: 'catalogo',
    tab: 'Catálogo pronto',
    title: 'Catálogo pronto das marcas que você já vende.',
    text: 'Natura, O Boticário, Avon e outras já estão cadastradas. Menos digitação, mais tempo para vender.',
    points: ['Produtos atualizados e organizados', 'Fotos, nomes e categorias prontos', 'Cadastro rápido no seu estoque'],
    Demo: CatalogDemo,
    demoLabel: 'Tela de novo produto com busca, filtro por marca e produtos do catálogo',
  },
  {
    id: 'assistente',
    tab: 'Assistente',
    title: 'Uma ajuda sempre que você precisar.',
    text: 'Tire dúvidas e peça ajuda por texto ou por voz, sem precisar aprender nenhum menu.',
    points: [
      'Interação por texto, e por voz no app',
      'Respostas sobre estoque, vendas e lucro',
      'Prepara as alterações e você só confirma',
    ],
    Demo: AssistantDemo,
    demoLabel: 'Conversa com o assistente consultando produtos em falta e confirmando uma entrada no estoque',
  },
  {
    id: 'ofertas',
    tab: 'Ofertas e categorias',
    title: 'Organize seus produtos e destaque suas ofertas.',
    text: 'Organize os produtos por tipo e coloque preço promocional para destacar o que você quer vender.',
    points: ['Organização por categorias', 'Criação de ofertas com validade', 'Preços promocionais'],
    plan: 'A partir do plano Inicial',
    Demo: OffersDemo,
    demoLabel: 'Edição de produto com preço promocional, validade e categoria',
  },
  {
    id: 'kits',
    tab: 'Cestas e kits',
    title: 'Monte kits especiais e venda mais.',
    text: 'Junte produtos num presente com preço especial, ótimo para datas como Dia das Mães.',
    points: ['Combinação de produtos do seu estoque', 'Criação de kits personalizados', 'Preços especiais para conjuntos'],
    plan: 'A partir do plano Inicial',
    Demo: KitsDemo,
    demoLabel: 'Cadastro de uma cesta com os produtos que vêm junto',
  },
  {
    id: 'relatorios',
    tab: 'Relatórios',
    title: 'Entenda suas vendas e tome decisões melhores.',
    text: 'Veja o que mais vende e o que está parado há tempo, para decidir o que comprar de novo.',
    points: ['Acompanhamento de vendas', 'Produtos mais vendidos', 'Produtos parados há mais de 30 dias'],
    plan: 'Mais vendidos no plano Inicial · parados no Pro',
    Demo: ReportsDemo,
    demoLabel: 'Relatórios com totais de vendas, produtos mais vendidos e produtos parados',
  },
  {
    id: 'app-e-site',
    tab: 'App e site',
    title: 'Sua revenda com você, onde estiver.',
    text: 'Use pelo app ou pelo site. Seus dados ficam guardados e protegidos, e você acessa de onde estiver.',
    points: ['Acesso pelo celular', 'Acesso pelo computador', 'As mesmas informações nos dois, com a mesma conta'],
    Demo: DevicesDemo,
    demoLabel: 'O painel do Revendaja no computador e a tela inicial no celular',
  },
];

function SignupLink({ appHref }: { appHref: string | null }) {
  return (
    <Link href={appHref ?? '/register'} className="lp-btn lp-btn-primary mt-8 px-5 py-2">
      {appHref ? 'Ir para o painel' : 'Criar conta grátis'}
      <LandingIcon name="arrow" className="lp-arrow h-4 w-4" />
    </Link>
  );
}

function FeatureText({ feature }: { feature: Feature }) {
  return (
    <>
      <h3 className="text-balance text-lg font-bold leading-tight tracking-tight sm:text-3xl">{feature.title}</h3>
      <p className="mt-4 text-sm leading-6 text-ink-600">{feature.text}</p>
      <ul className="mt-6 flex flex-col gap-2.5 text-sm text-ink-800">
        {feature.points.map((point) => (
          <li key={point} className="flex items-start gap-3">
            <LandingIcon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-primary-500" />
            {point}
          </li>
        ))}
      </ul>
      {feature.plan && <p className="mt-5 text-xs text-ink-500">{feature.plan}</p>}
    </>
  );
}

export function Features({ appHref = null }: { appHref?: string | null }) {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const CurrentDemo = FEATURES[selected].Demo;

  // Padrão de abas acessível: as setas, Home e End trocam de aba e levam o foco junto.
  function onKeyDown(event: KeyboardEvent) {
    const last = FEATURES.length - 1;
    const next = {
      ArrowRight: selected === last ? 0 : selected + 1,
      ArrowLeft: selected === 0 ? last : selected - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    tabs.current[next]?.focus();
  }

  return (
    <section id="funcionalidades" className="lp-backdrop overflow-x-clip bg-white px-6 py-24 text-ink-900 md:py-32">
      <div className="mx-auto max-w-7xl">
        {/* Mesma composição do topo: título grande à esquerda, apoio curto à direita. */}
        <div data-reveal="heading" className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="lp-h-title text-[clamp(1.875rem,9vw,2.25rem)] font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Tudo para facilitar <br className="hidden sm:block" />
            suas vendas.
          </h2>
          <p className="lp-h-text max-w-sm text-sm leading-6 text-ink-600">
            Do catálogo aos relatórios: recursos pensados para o dia a dia de quem revende.
          </p>
        </div>

        <div data-reveal="panel" className="mt-12 md:mt-20">
          {/* Celular: o texto abre embaixo do item tocado e a tela, logo depois da lista, troca junto. */}
          <div className="lg:hidden">
            <ul className="divide-y divide-ink-100 border-y border-ink-100">
              {FEATURES.map((feature, index) => {
                const active = index === selected;
                return (
                  <li key={feature.id}>
                    <button
                      type="button"
                      aria-expanded={active}
                      aria-controls={`item-${feature.id}`}
                      onClick={(event) => {
                        const button = event.currentTarget;
                        setSelected(index);
                        // Se o texto que fechou acima empurrar o item para fora da tela, traz de volta.
                        setTimeout(() => button.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 320);
                      }}
                      className={`flex w-full cursor-pointer scroll-mt-4 items-center justify-between gap-4 py-4 text-left text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500 ${
                        active ? 'text-ink-900' : 'text-ink-500'
                      }`}
                    >
                      {feature.tab}
                      <span
                        aria-hidden
                        className={`text-2xl font-light leading-none text-primary-500 transition duration-300 motion-reduce:transition-none ${
                          active ? 'rotate-45' : ''
                        }`}
                      >
                        +
                      </span>
                    </button>
                    <div
                      id={`item-${feature.id}`}
                      className={`grid transition-all duration-300 motion-reduce:transition-none ${
                        active ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="pb-5">
                          <FeatureText feature={feature} />
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* A key troca o nó a cada clique, para a animação de entrada tocar de novo. */}
            <div key={FEATURES[selected].id} className="lp-tab mt-8">
              <div
                role="img"
                aria-label={FEATURES[selected].demoLabel}
                className="lp-tab-demo mx-auto w-full max-w-lg select-none"
              >
                <CurrentDemo />
              </div>
            </div>
            <SignupLink appHref={appHref} />
          </div>

          <div className="hidden lg:block">
            <div
              role="tablist"
              aria-label="Funcionalidades"
              onKeyDown={onKeyDown}
              className="relative grid grid-cols-6 border-b border-ink-100"
            >
              {/* Um indicador só, que desliza entre as abas; por ser transition, dá para mudar de ideia no meio. */}
              <span
                aria-hidden
                className="lp-slide absolute -bottom-px left-0 h-0.5 w-1/6 rounded-full bg-primary-500"
                style={{ translate: `${selected * 100}% 0` }}
              />
              {FEATURES.map((feature, index) => {
                const active = index === selected;
                return (
                  <button
                    key={feature.id}
                    ref={(element) => {
                      tabs.current[index] = element;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${feature.id}`}
                    aria-selected={active}
                    aria-controls={`painel-${feature.id}`}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setSelected(index)}
                    className={`relative min-w-0 cursor-pointer text-balance px-1 py-4 text-left text-sm font-medium leading-tight transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500 ${
                      active ? 'text-ink-900' : 'text-ink-500 hover:text-ink-900'
                    }`}
                  >
                    {feature.tab}
                  </button>
                );
              })}
            </div>

            {/* No desktop os painéis ficam empilhados: a altura é a do maior e a página não pula ao trocar. */}
            <div className="lg:grid">
              {FEATURES.map((feature, index) => {
                const active = index === selected;
                return (
                  <div
                    key={feature.id}
                    role="tabpanel"
                    id={`painel-${feature.id}`}
                    aria-labelledby={`tab-${feature.id}`}
                    className={`grid items-center gap-12 pt-10 lg:col-start-1 lg:row-start-1 lg:grid-cols-2 lg:gap-20 lg:pt-16 ${
                      active ? 'lp-tab' : 'invisible'
                    }`}
                  >
                    <div className="lp-tab-text min-w-0 max-w-md">
                      <FeatureText feature={feature} />
                    <SignupLink appHref={appHref} />
                    </div>

                    <div role="img" aria-label={feature.demoLabel} className="lp-tab-demo mx-auto w-full min-w-0 max-w-lg select-none">
                      <feature.Demo />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

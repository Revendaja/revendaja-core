import type { CSSProperties } from 'react';

const STEPS = [
  {
    title: 'Crie sua conta',
    text: 'Cadastro rápido e sem cartão. Você escolhe as marcas que revende e já pode começar.',
  },
  {
    title: 'Adicione seus produtos',
    text: 'Escolha no catálogo das marcas: nome, foto e descrição já vêm prontos. Você só coloca o preço.',
  },
  {
    title: 'Venda e acompanhe',
    text: 'Mande o link da sua vitrine no WhatsApp, registre as vendas e veja quem já pagou.',
  },
];

export function HowItWorks() {
  return (
    <section id="como-funciona" className="bg-cream px-6 py-24 text-ink-900 md:py-32">
      <div className="mx-auto max-w-7xl">
        {/* Mesma composição minimalista do topo e das funcionalidades. */}
        <div data-reveal="heading" className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="lp-h-title text-[clamp(1.875rem,9vw,2.25rem)] font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Comece a usar em <br className="hidden sm:block" />
            poucos minutos.
          </h2>
          <p className="lp-h-text max-w-sm text-sm leading-6 text-ink-600">
            Sem treinamento e sem complicação. Se você usa WhatsApp, vai usar o Revendaja.
          </p>
        </div>

        <ol className="mt-14 grid gap-10 md:mt-20 md:grid-cols-3 md:gap-8 lg:gap-14">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              data-reveal="step"
              style={{ '--i': index } as CSSProperties}
              className="group relative pt-6"
            >
              {/* Linha do topo: se desenha na chegada e fica laranja no hover. */}
              <span aria-hidden className="lp-line absolute inset-x-0 top-0 h-px bg-ink-200" />
              <span
                aria-hidden
                className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-primary-500 transition duration-500 group-hover:scale-x-100 motion-reduce:transition-none"
              />
              <div className="lp-after">
                <span aria-hidden className="block origin-left text-6xl font-bold leading-none tracking-tighter text-primary-500/25 transition duration-500 group-hover:scale-110 group-hover:text-primary-500 motion-reduce:transition-none md:text-7xl">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="mt-6 text-xl font-bold tracking-tight">{step.title}</h3>
                <p className="mt-3 max-w-sm text-sm leading-6 text-ink-600">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

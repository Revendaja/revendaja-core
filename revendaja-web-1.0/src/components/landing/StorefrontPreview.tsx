import type { CSSProperties } from 'react';
import Link from 'next/link';
import { LandingIcon } from './icons';
import { IPhone } from './IPhone';

const EXAMPLE_STORE = 'https://lealperfumaria.revendaja.com';

const POINTS = [
  { title: 'Seu endereço próprio', text: 'Como sualoja.revendaja.com, para mandar nas conversas e no status.' },
  { title: 'Pedido direto no WhatsApp', text: 'As clientes veem fotos e preços e pedem por lá mesmo.' },
  { title: 'Sem app e sem cadastro', text: 'Elas não precisam baixar nada nem criar conta.' },
];

// Tela de uma vitrine publicada (lealperfumaria.revendaja.com), capturada na largura do iPhone 16.
function Storefront() {
  return (
    <>
      {/* Cabeçalho parado (recorte do topo da captura) e o restante rolando devagar, como no site. */}
      <div className="relative z-10 aspect-[786/305] shrink-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- captura já comprimida */}
        <img src="/vitrine-exemplo.webp" alt="" width={786} height={4200} loading="lazy" className="block w-full" />
      </div>
      <div className="lp-screen relative min-h-0 flex-1 overflow-hidden [container-type:size]">
        {/* eslint-disable-next-line @next/next/no-img-element -- mesma captura, sem o cabeçalho */}
        <img src="/vitrine-exemplo.webp" alt="" width={786} height={4200} loading="lazy" className="lp-screen-page -mt-[38.8%] block w-full" />
      </div>
      <div className="shrink-0 border-t border-ink-100 px-[0.9em] pt-[0.5em]">
        <p className="rounded-[0.9em] bg-ink-50 py-[0.7em] text-center text-[0.85em] text-ink-700">
          lealperfumaria.revendaja.com
        </p>
      </div>
    </>
  );
}

export function StorefrontPreview() {
  return (
    <section id="vitrine" className="relative overflow-hidden bg-black px-6 py-24 text-white md:py-32">
      <div className="relative mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-2 lg:gap-20">
        <div className="max-w-2xl">
          <div data-reveal="heading">
            <h2 className="lp-h-title text-[clamp(1.875rem,9vw,2.25rem)] font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.25rem]">
              Sua loja online, <span className="block text-primary-500">no link do WhatsApp.</span>
            </h2>
            <p className="lp-h-text mt-5 max-w-md text-base leading-7 text-white/70">
              Chega de mandar foto por foto. Você manda um link e a cliente escolhe com calma.
            </p>
          </div>

          <ul className="mt-10 max-w-md border-b border-white/10">
            {POINTS.map((point, index) => (
              <li
                key={point.title}
                data-reveal="left"
                style={{ '--i': index } as CSSProperties}
                className="group flex gap-5 border-t border-white/10 py-5"
              >
                <span aria-hidden className="pt-0.5 text-sm font-semibold text-primary-500">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span>
                  <span className="block font-semibold transition-colors group-hover:text-primary-300">{point.title}</span>
                  <span className="mt-1 block text-sm leading-6 text-white/60">{point.text}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className="lp-btn lp-btn-primary px-5 py-2">
              Criar minha vitrine
              <LandingIcon name="arrow" className="lp-arrow h-4 w-4" />
            </Link>
            <a href={EXAMPLE_STORE} target="_blank" rel="noopener noreferrer" className="lp-btn lp-btn-ghost px-5 py-2 font-semibold">
              Ver uma loja de verdade
            </a>
          </div>
        </div>

        <div data-reveal="phone" className="relative">
          {/* Arcos de luz, como os da foto do topo. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="lp-orbit absolute aspect-square w-[min(36rem,110%)] rounded-full" />
            <span className="lp-orbit lp-orbit-back absolute aspect-square w-[min(27rem,86%)] rounded-full" />
          </div>
          <div aria-hidden className="lp-glow pointer-events-none absolute inset-x-[10%] inset-y-[12%] rounded-full bg-primary-500/35 blur-[120px]" />
          <div role="img" aria-label="Vitrine da Leal Perfumaria, uma loja feita no Revendaja, aberta em um iPhone" className="relative">
            <IPhone className="lp-float mx-auto w-full max-w-[18rem] sm:max-w-[20.5rem]">
              <Storefront />
            </IPhone>
          </div>
        </div>
      </div>
    </section>
  );
}

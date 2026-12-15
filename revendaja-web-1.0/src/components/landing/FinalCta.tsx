import Link from 'next/link';
import { LandingIcon } from './icons';

// O que já vem no plano Gratuito.
const POINTS = [
  { title: 'Catálogo pronto', text: 'Produtos das marcas com foto e descrição.' },
  { title: 'Vitrine online', text: 'Um link seu para mandar no WhatsApp.' },
  { title: 'Controle de vendas', text: 'Veja o que vendeu e quem já pagou.' },
];

export function FinalCta({ appHref = null }: { appHref?: string | null }) {
  return (
    <section className="lp-backdrop overflow-clip bg-black px-6 py-24 text-white md:py-32">
      <div className="mx-auto max-w-7xl">
        {/* Duas colunas iguais: título com o texto em cima; lista com os botões embaixo, na mesma altura. */}
        <div data-reveal="heading" className="grid gap-y-10 lg:grid-cols-2 lg:gap-x-20">
          <h2 className="lp-h-title text-[clamp(1.875rem,9vw,2.25rem)] font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Organize sua revenda <br className="hidden sm:block" />
            hoje mesmo.
          </h2>
          <p className="lp-h-text text-sm leading-6 text-ink-300 lg:self-center lg:text-base lg:leading-7">
            Crie sua conta grátis em poucos minutos, sem cartão, e comece a vender com mais controle.
          </p>

          <ul className="lp-h-text border-y border-white/10">
            {POINTS.map((point) => (
              <li key={point.title} className="group flex gap-5 border-t border-white/10 py-4 first:border-t-0">
                <span aria-hidden className="w-5 shrink-0 pt-0.5 text-sm font-semibold tabular-nums text-primary-500">
                  {String(POINTS.indexOf(point) + 1).padStart(2, '0')}
                </span>
                <span>
                  <span className="block font-semibold transition-colors group-hover:text-primary-300">{point.title}</span>
                  <span className="mt-1 block text-sm leading-6 text-white/60">{point.text}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="lp-h-text flex flex-col justify-center border-white/10 lg:border-y lg:py-6">
            <Link href={appHref ?? '/register'} className="lp-btn lp-btn-primary h-12 w-full px-7">
              {appHref ? 'Ir para o painel' : 'Criar conta grátis'}
              <LandingIcon name="arrow" className="lp-arrow h-4 w-4" />
            </Link>

            <p className="mt-8 text-center text-xs text-white/50">Futuramente na Apple Store e na Play Store</p>
            {/* Sem link: o app ainda não foi publicado nas lojas. */}
            <ul className="mt-3 grid grid-cols-2 gap-3">
              {STORES.map((store) => (
                <li
                  key={store.name}
                  className="flex h-12 items-center justify-center gap-2.5 whitespace-nowrap rounded-full border border-white/15 text-sm font-semibold text-white/85"
                >
                  {store.logo}
                  {store.name}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

const STORES = [
  {
    name: 'Play Store',
    logo: (
      <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5 shrink-0">
        <path fill="#00d7fe" d="M3.6 2.3c-.2.2-.3.6-.3 1v17.4c0 .4.1.8.3 1L13.4 12z" />
        <path fill="#00f076" d="m3.6 2.3 9.8 9.7 3.2-3.2L5.2 2.3c-.6-.4-1.2-.3-1.6 0z" />
        <path fill="#ff3a44" d="m3.6 21.7c.4.3 1 .4 1.6 0l11.4-6.5-3.2-3.2z" />
        <path fill="#ffc900" d="m16.6 8.8-3.2 3.2 3.2 3.2 3.8-2.2c1.1-.6 1.1-1.4 0-2z" />
      </svg>
    ),
  },
  {
    name: 'Apple Store',
    logo: (
      <svg viewBox="0 0 24 24" aria-hidden fill="currentColor" className="h-5 w-5 shrink-0">
        <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
      </svg>
    ),
  },
];

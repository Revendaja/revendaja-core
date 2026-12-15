import { Fragment, type CSSProperties } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LandingIcon } from './icons';

const NAV_LINKS = [
  { href: '#funcionalidades', label: 'Funcionalidades' },
  { href: '#vitrine', label: 'Vitrine' },
  { href: '#planos', label: 'Planos' },
  { href: '#faq', label: 'FAQ' },
];

// Cada palavra sobe de dentro de uma "máscara", uma depois da outra.
function Words({ text, start = 0 }: { text: string; start?: number }) {
  return text.split(' ').map((word, index) => (
    <Fragment key={word}>
      {index > 0 && ' '}
      <span className="lp-mask">
        <span className="lp-word" style={{ '--i': start + index } as CSSProperties}>
          {word}
        </span>
      </span>
    </Fragment>
  ));
}

// appHref: destino do app para quem já está logado (null para visitantes).
export function Hero({ appHref = null }: { appHref?: string | null }) {
  return (
    <section className="relative isolate flex min-h-screen flex-col overflow-hidden bg-black text-white">
      <div className="absolute inset-y-0 -right-[4%] left-0 -z-20 lg:left-[14%] lg:[mask-image:linear-gradient(to_right,transparent,black_25%)] lp-iris">
        <Image src="/bg.png" alt="" fill priority sizes="100vw" className="lp-zoom object-cover object-[68%_center]" />
      </div>
      {/* Escurece a esquerda e a base para dar contraste ao texto sem esconder a modelo. */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black via-black/40 to-transparent lg:via-black/20" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/90 via-black/20 to-black/30" />

      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-6 py-5">
        <Link href="/" aria-label="Revendaja" style={{ '--i': 0 } as CSSProperties} className="lp-drop transition-opacity hover:opacity-80">
          <Image src="/logo-branco.png" alt="Revendaja" width={150} height={50} priority className="h-auto w-28 sm:w-[150px]" />
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-medium text-white/80 md:flex">
          {NAV_LINKS.map((link, index) => (
            <a key={link.href} href={link.href} style={{ '--i': index + 1 } as CSSProperties} className="lp-drop lp-nav-link hover:text-white">
              {link.label}
            </a>
          ))}
        </nav>

        <div style={{ '--i': 5 } as CSSProperties} className="lp-drop flex items-center gap-4 sm:gap-7">
          {appHref ? (
            <Link
              href={appHref}
              className="lp-btn lp-btn-primary whitespace-nowrap px-4 py-2 sm:px-5"
            >
              Ir para o painel
            </Link>
          ) : (
            <>
              <Link href="/login" className="lp-nav-link text-sm font-semibold text-white/90 hover:text-white">
                Entrar
              </Link>
              <Link
                href="/register"
                className="lp-btn lp-btn-primary whitespace-nowrap px-4 py-2 sm:px-5"
              >
                Começar agora
              </Link>
            </>
          )}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-6 pb-14 pt-24">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <h1 className="max-w-2xl text-balance text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl xl:text-[3.5rem]">
            <Words text="Mais vendas, menos" />
            <br className="hidden sm:block" />{' '}
            <Words text="bagunça na sua revenda" start={3} />
          </h1>

          <div className="flex max-w-sm flex-col gap-5">
            <p className="lp-focus text-sm leading-5 text-white/75">
              Revende Natura, O Boticário, Avon ou outras marcas? Controle pedidos, estoque e pagamentos
              num só app e envie seu catálogo para as clientes pelo WhatsApp.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href={appHref ?? '/register'}
                style={{ '--i': 0 } as CSSProperties}
                className="lp-btn lp-btn-primary lp-spring h-12 px-7"
              >
                {appHref ? 'Ir para o painel' : 'Começar agora'}
                <LandingIcon name="arrow" className="lp-arrow h-4 w-4" />
              </Link>
              <a
                href="#funcionalidades"
                style={{ '--i': 1 } as CSSProperties}
                className="lp-btn lp-btn-ghost lp-spring h-12 px-6 font-semibold"
              >
                Saiba mais
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import Image from 'next/image';
import Link from 'next/link';
import { CONTACT_EMAIL } from '@/lib/legal';

const PRODUCT_LINKS = [
  { href: '#funcionalidades', label: 'Funcionalidades' },
  { href: '#vitrine', label: 'Vitrine' },
  { href: '#planos', label: 'Planos' },
  { href: '#faq', label: 'Dúvidas' },
];

const LEGAL_LINKS = [
  { href: '/privacidade', label: 'Política de privacidade' },
  { href: '/excluir-conta', label: 'Excluir minha conta' },
];

const linkClass = 'lp-nav-link text-sm text-white/55 hover:text-white';
const titleClass = 'text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40';

export function Footer() {
  return (
    <footer className="relative bg-black px-6 pb-8 pt-16 text-white md:pt-20">
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary-500/50 to-transparent" />
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-12 lg:grid-cols-[2fr_1fr_1fr_1.2fr] lg:gap-x-12">
        <div className="col-span-2 lg:col-span-1">
          <Link href="/" aria-label="Revendaja" className="inline-block transition-opacity hover:opacity-80">
            <Image src="/logo-branco.png" alt="Revendaja" width={150} height={50} />
          </Link>
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-white/55">
            Vendas, estoque e vitrine online para quem revende cosméticos.
          </p>
        </div>

        <nav aria-label="Produto">
          <p className={titleClass}>Produto</p>
          <ul className="mt-5 flex flex-col items-start gap-3.5">
            {PRODUCT_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} className={linkClass}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Legal">
          <p className={titleClass}>Legal</p>
          <ul className="mt-5 flex flex-col items-start gap-3.5">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="col-span-2 lg:col-span-1">
          <p className={titleClass}>Contato</p>
          <p className="mt-5 text-sm text-white/55">Dúvidas ou sugestões? Escreva para a gente.</p>
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="mt-4 inline-flex max-w-full items-center break-all rounded-full border border-white/15 px-4 py-2.5 text-sm font-medium text-white/85 transition-colors hover:border-primary-500/60 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
          >
            {CONTACT_EMAIL}
          </a>
        </div>
      </div>

      <div className="mx-auto mt-16 flex max-w-7xl flex-col-reverse gap-4 border-t border-white/10 pt-6 text-xs text-white/40 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Revendaja. Todos os direitos reservados.</p>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0 })}
          className="cursor-pointer self-start py-2 font-medium transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 sm:self-auto"
        >
          Voltar ao topo ↑
        </button>
      </div>
    </footer>
  );
}

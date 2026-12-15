'use client';

import { useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';

const LINKS = [
  { href: '#funcionalidades', label: 'Funcionalidades' },
  { href: '#vitrine', label: 'Vitrine' },
  { href: '#planos', label: 'Planos' },
  { href: '#faq', label: 'FAQ' },
];

// Botão hambúrguer + menu em tela cheia. O <dialog> fica na camada de cima e já traz Esc e foco preso.
export function MobileMenu({ appHref = null, className = '' }: { appHref?: string | null; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        aria-label="Abrir menu"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-400 ${className}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      <dialog
        ref={dialog}
        aria-label="Menu"
        className="lp-menu m-0 h-dvh max-h-none w-full max-w-none flex-col bg-black px-6 pb-8 pt-5 text-white open:flex"
      >
        <div className="flex items-center justify-between">
          <Image src="/logo-branco.png" alt="Revendaja" width={150} height={50} className="h-auto w-28" />
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={close}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-400"
          >
            <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <nav aria-label="Menu principal" className="mt-10 border-b border-white/10">
          {LINKS.map((link, index) => (
            <a
              key={link.href}
              href={link.href}
              onClick={close}
              className="flex items-center gap-5 border-t border-white/10 py-5 text-2xl font-semibold tracking-tight"
            >
              <span aria-hidden className="w-5 text-sm tabular-nums text-primary-500">
                {String(index + 1).padStart(2, '0')}
              </span>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="mt-auto flex flex-col gap-3 pt-10">
          <Link href={appHref ?? '/register'} className="lp-btn lp-btn-primary h-12 px-7">
            {appHref ? 'Ir para o painel' : 'Começar agora'}
          </Link>
          {!appHref && (
            <Link href="/login" className="lp-btn lp-btn-ghost h-12 px-7 font-semibold">
              Entrar
            </Link>
          )}
        </div>
      </dialog>
    </>
  );
}

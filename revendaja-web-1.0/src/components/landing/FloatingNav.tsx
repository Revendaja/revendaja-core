'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { MobileMenu } from './MobileMenu';

const SECTIONS = [
  { id: 'funcionalidades', label: 'Funcionalidades' },
  { id: 'vitrine', label: 'Vitrine' },
  { id: 'planos', label: 'Planos' },
  { id: 'faq', label: 'FAQ' },
];

// Menu que aparece depois do topo: acompanha a seção atual e mantém o cadastro sempre por perto.
export function FloatingNav({ appHref = null }: { appHref?: string | null }) {
  const [visible, setVisible] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setVisible(window.scrollY > window.innerHeight * 0.75);
      const line = window.innerHeight * 0.4;
      setActive(
        SECTIONS.findLastIndex(({ id }) => {
          const section = document.getElementById(id);
          return section !== null && section.getBoundingClientRect().top <= line;
        }),
      );
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div
      inert={!visible}
      className={`lp-float-nav fixed inset-x-0 top-3 z-50 mx-auto flex items-center justify-between gap-2 rounded-full border border-white/10 bg-ink-900/85 p-1.5 text-white shadow-[0_16px_40px_-16px_rgb(0_0_0/0.6)] backdrop-blur-xl ${
        visible
          ? 'w-[min(calc(100%-1.5rem),80rem)] translate-y-0 opacity-100 md:w-[min(calc(100%-3rem),80rem)]'
          : 'w-44 -translate-y-20 opacity-0'
      }`}
    >
      <Link href="/" aria-label="Revendaja" className="shrink-0 pl-3 transition-opacity hover:opacity-80 sm:pl-4">
        <Image src="/logo-branco.png" alt="Revendaja" width={120} height={40} className="h-auto w-[6.5rem] sm:w-[7.5rem]" />
      </Link>
      <nav aria-label="Seções" className="absolute left-1/2 hidden w-[32rem] -translate-x-1/2 grid-cols-4 lg:grid">
        {/* Um indicador só, que desliza até a seção atual. */}
        <span
          aria-hidden
          className={`lp-slide absolute inset-y-0 left-0 w-1/4 rounded-full bg-white/12 ${active < 0 ? 'opacity-0' : ''}`}
          style={{ translate: `${Math.max(active, 0) * 100}% 0` }}
        />
        {SECTIONS.map((section, index) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            aria-current={index === active ? 'true' : undefined}
            className={`relative flex h-10 items-center justify-center rounded-full text-[13px] font-medium transition-colors ${
              index === active ? 'text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            {section.label}
          </a>
        ))}
      </nav>

      <div className="flex shrink-0 items-center gap-2">
        <Link href={appHref ?? '/register'} className="lp-btn lp-btn-primary h-10 whitespace-nowrap px-4 sm:px-5">
          {appHref ? 'Painel' : 'Criar conta'}
        </Link>
        <MobileMenu appHref={appHref} className="lg:hidden" />
      </div>
    </div>
  );
}

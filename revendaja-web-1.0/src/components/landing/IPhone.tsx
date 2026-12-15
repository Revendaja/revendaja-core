// Moldura de iPhone 16 nas proporções do aparelho (71,6 x 147,6 mm; tela de 393 x 852 pt).
// Tudo é medido em relação à largura, então fica igual em qualquer tamanho: dentro da tela, 1em = 16pt.

const BUTTON = 'absolute w-[1.3cqw] bg-gradient-to-b from-[#5b5c61] via-[#2b2c30] to-[#5b5c61]';

export function IPhone({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`[container-type:inline-size] ${className}`}>
      <div className="relative aspect-[716/1476] w-full">
        {/* Botão de Ação, volume, lateral e Controle da Câmera. */}
        <span aria-hidden className={`${BUTTON} -left-[0.9cqw] top-[17%] h-[4%] rounded-l-sm`} />
        <span aria-hidden className={`${BUTTON} -left-[0.9cqw] top-[24%] h-[8%] rounded-l-sm`} />
        <span aria-hidden className={`${BUTTON} -left-[0.9cqw] top-[33.5%] h-[8%] rounded-l-sm`} />
        <span aria-hidden className={`${BUTTON} -right-[0.9cqw] top-[27%] h-[12%] rounded-r-sm`} />
        <span aria-hidden className={`${BUTTON} -right-[0.9cqw] top-[62%] h-[7%] rounded-r-sm`} />

        {/* Aro de alumínio, borda preta e tela. */}
        <div className="h-full rounded-[17cqw] bg-[linear-gradient(145deg,#8b8d93,#2a2b2f_18%,#1b1c1f_50%,#3a3b40_82%,#909298)] p-[1.1cqw] shadow-[0_8cqw_14cqw_-6cqw_rgba(0,0,0,0.55)]">
          <div className="h-full rounded-[16cqw] bg-black p-[2.3cqw] ring-1 ring-white/10">
            <div className="relative flex h-full flex-col overflow-hidden rounded-[13.8cqw] bg-white text-left text-ink-900 [font-size:4.05cqw]">
              <div className="flex h-[3.4em] shrink-0 items-center justify-between px-[1.9em] pt-[0.3em]">
                <span className="text-[1.05em] font-semibold leading-none">9:41</span>
                <span aria-hidden className="flex items-center gap-[0.35em]">
                  <svg viewBox="0 0 18 12" className="h-[0.75em] w-[1.1em] fill-current">
                    <rect x="0" y="8" width="3" height="4" rx="1" />
                    <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
                    <rect x="10" y="3" width="3" height="9" rx="1" />
                    <rect x="15" y="0" width="3" height="12" rx="1" />
                  </svg>
                  <svg viewBox="0 0 16 12" className="h-[0.75em] w-[1em] fill-current">
                    <path d="M8 2.2c2.3 0 4.4.9 6 2.4l1.4-1.4C13.5 1.2 10.9 0 8 0S2.5 1.2.6 3.2L2 4.6c1.6-1.5 3.7-2.4 6-2.4Zm0 4c1.2 0 2.3.5 3.2 1.3l1.4-1.4C11.4 4.9 9.8 4.2 8 4.2s-3.4.7-4.6 1.9l1.4 1.4C5.7 6.7 6.8 6.2 8 6.2Zm0 3.6-1.8-1.1L8 12l1.8-3.3L8 9.8Z" />
                  </svg>
                  <svg viewBox="0 0 27 13" className="h-[0.8em] w-[1.65em]">
                    <rect x="0.5" y="0.5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" opacity="0.35" />
                    <rect x="2" y="2" width="20" height="9" rx="2" fill="currentColor" />
                    <path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z" fill="currentColor" opacity="0.4" />
                  </svg>
                </span>
              </div>

              {/* Ilha Dinâmica. */}
              <span aria-hidden className="absolute left-1/2 top-[0.7em] flex h-[2.3em] w-[7.8em] -translate-x-1/2 items-center justify-end rounded-full bg-black pr-[0.55em]">
                <span className="h-[0.75em] w-[0.75em] rounded-full bg-[#101a2c] ring-1 ring-white/10" />
              </span>

              <div className="flex min-h-0 flex-1 flex-col">{children}</div>

              <span aria-hidden className="mx-auto mb-[0.5em] mt-[0.4em] h-[0.3em] w-[8.4em] shrink-0 rounded-full bg-black" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

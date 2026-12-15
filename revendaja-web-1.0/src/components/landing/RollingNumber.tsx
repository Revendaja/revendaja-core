import type { CSSProperties } from 'react';

// Cada dígito é uma coluna de 0 a 9 que rola até o valor quando o [data-reveal] em volta entra na tela.
export function RollingNumber({ value }: { value: string }) {
  return (
    <>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex whitespace-pre leading-none">
        {Array.from(value, (char, index) =>
          /\d/.test(char) ? (
            <span key={index} className="inline-block h-[1em] overflow-hidden">
              <span className="lp-digit flex flex-col" style={{ '--d': char, '--k': index } as CSSProperties}>
                {Array.from({ length: 10 }, (_, digit) => (
                  <span key={digit} className="h-[1em]">
                    {digit}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span key={index}>{char}</span>
          ),
        )}
      </span>
    </>
  );
}

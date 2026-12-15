import { useEffect } from 'react';

// Faz a onda dos botões .lp-btn nascer do ponto exato do clique ou do toque.
export function usePressOrigin() {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>('.lp-btn') : null;
      if (!button) return;
      const box = button.getBoundingClientRect();
      button.style.setProperty('--press-x', `${event.clientX - box.left}px`);
      button.style.setProperty('--press-y', `${event.clientY - box.top}px`);
      // Reinicia a animação se a pessoa tocar de novo antes de a onda anterior acabar.
      button.removeAttribute('data-press');
      void button.offsetWidth;
      button.setAttribute('data-press', '');
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);
}

import { useEffect } from 'react';

// Marca com data-in cada [data-reveal] que entra na tela; as animações de chegada ficam no globals.css.
// Também acompanha elementos que aparecem depois da montagem: sem isso eles ficariam invisíveis.
export function useReveal() {
  useEffect(() => {
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.setAttribute('data-in', '');
                observer?.unobserve(entry.target);
              }
            },
            { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
          );

    // observe() repetido no mesmo elemento não faz nada, então pode varrer tudo de novo.
    const scan = () => {
      for (const item of document.querySelectorAll('[data-reveal]:not([data-in])')) {
        if (observer) observer.observe(item);
        else item.setAttribute('data-in', '');
      }
    };
    scan();
    const added = new MutationObserver(scan);
    added.observe(document.body, { childList: true, subtree: true });

    return () => {
      added.disconnect();
      observer?.disconnect();
    };
  }, []);
}

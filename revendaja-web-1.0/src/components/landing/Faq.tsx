import type { CSSProperties } from 'react';
import Link from 'next/link';
import { SectionHeading } from './SectionHeading';
import { LandingIcon } from './icons';

const QUESTIONS = [
  {
    q: 'Preciso entender de tecnologia?',
    a: 'Não. O Revendaja foi feito para quem nunca usou um sistema. Se você sabe mandar mensagem no WhatsApp, consegue usar.',
  },
  {
    q: 'Tem custo para começar?',
    a: 'Não. O plano Gratuito não cobra nada e não pede cartão. Quando sua revenda crescer, você escolhe se quer um plano com mais recursos.',
  },
  {
    q: 'Minhas clientes precisam baixar o app?',
    a: 'Não. Elas abrem o link da sua vitrine no celular, escolhem os produtos e pedem pelo WhatsApp, sem criar conta.',
  },
  {
    q: 'Vendo mais de uma marca. Funciona?',
    a: 'Funciona. Você mistura produtos de várias marcas na mesma vitrine e no mesmo controle de estoque e vendas.',
  },
  {
    q: 'Posso mudar de plano depois?',
    a: 'Pode, dentro do próprio app e quando quiser. Você gerencia a assinatura na sua conta, sem precisar falar com ninguém.',
  },
  {
    q: 'Meus dados e os das minhas clientes estão seguros?',
    a: 'Tratamos tudo conforme a LGPD e você pode pedir a exclusão da conta quando quiser. Se quiser saber os detalhes, leia a nossa política de privacidade.',
    link: { href: '/privacidade', label: 'Ver política de privacidade' },
  },
];

export function Faq() {
  return (
    <section id="faq" className="lp-backdrop overflow-clip bg-white px-6 py-20 md:py-28">
      <div className="mx-auto max-w-3xl">
        <SectionHeading eyebrow="Dúvidas" title="Perguntas frequentes" text="O que você precisa saber antes de começar a sua revenda com a gente." />

        <div className="mt-12 flex flex-col gap-3 md:mt-14">
          {QUESTIONS.map((item, index) => (
            <details key={item.q} data-reveal="unfold" style={{ '--i': index } as CSSProperties} className="lp-faq group rounded-2xl border border-ink-100 bg-white px-5 transition-[border-color,box-shadow] duration-300 hover:border-primary-200 hover:shadow-[0_16px_32px_-20px_rgb(26_27_37/0.3)] open:border-primary-300 open:shadow-[0_20px_40px_-22px_rgb(255_107_0/0.45)] motion-reduce:transition-none sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-base font-semibold text-ink-900 transition-colors marker:hidden hover:text-primary-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 [&::-webkit-details-marker]:hidden sm:text-lg">
                {item.q}
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-50 text-ink-600 transition duration-300 group-hover:bg-primary-50 group-hover:text-primary-600 group-open:rotate-180 group-open:bg-primary-500 group-open:text-white motion-reduce:transition-none">
                  <LandingIcon name="chevron" className="h-4 w-4" />
                </span>
              </summary>
              <div className="pb-6 pr-6 leading-relaxed sm:pr-12 text-ink-600">
                <p>{item.a}</p>
                {item.link && (
                  <Link href={item.link.href} className="mt-2 inline-block font-semibold text-primary-600 underline underline-offset-2 hover:text-primary-700">
                    {item.link.label}
                  </Link>
                )}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

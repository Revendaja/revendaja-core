import {
  BRAND_NAME,
  button,
  escapeHtml,
  firstName,
  heading,
  mutedParagraph,
  paragraph,
  renderLayout,
  renderText,
  type RenderedEmail,
} from './layout';

export interface CostAlertEmailItem {
  label: string;
  level: 'near' | 'forecast' | 'over';
  spentBrl: number;
  forecastBrl: number;
  limitBrl: number;
}

interface CostAlertEmailData {
  name: string;
  items: CostAlertEmailItem[];
  // Endereço da página de gastos no painel.
  url: string;
}

const brl = (value: number) =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function describe({ label, level, spentBrl, forecastBrl, limitBrl }: CostAlertEmailItem): string {
  switch (level) {
    case 'over':
      return `${label}: passou do limite. Já deu ${brl(spentBrl)} e o limite é ${brl(limitBrl)}.`;
    case 'forecast':
      return `${label}: vai passar do limite. Nesse ritmo fecha o mês em ${brl(forecastBrl)} e o limite é ${brl(limitBrl)}.`;
    case 'near':
      return `${label}: está chegando no limite. Já deu ${brl(spentBrl)} de ${brl(limitBrl)}.`;
  }
}

// Aviso para a administradora de que um gasto (ou o total) precisa de atenção.
export function costAlertEmail({ name, items, url }: CostAlertEmailData): RenderedEmail {
  const greeting = firstName(name);
  const over = items.some((item) => item.level === 'over');
  const subject = over
    ? `${BRAND_NAME}: um gasto passou do limite`
    : `${BRAND_NAME}: atenção aos gastos deste mês`;
  const lines = items.map(describe);
  const note = 'Cada aviso chega uma vez por mês. Você muda os limites na página de gastos.';

  const html = renderLayout({
    title: subject,
    preheader: lines[0] ?? subject,
    bodyHtml: [
      heading(`Olá, ${escapeHtml(greeting)}!`),
      ...lines.map((line) => paragraph(escapeHtml(line))),
      button('Ver os gastos', url),
      mutedParagraph(escapeHtml(note)),
    ].join(''),
  });

  const text = renderText([`Olá, ${greeting}!`, '', ...lines, '', url, '', note]);

  return { subject, html, text };
}

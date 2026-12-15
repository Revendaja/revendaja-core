/* eslint-disable @next/next/no-img-element -- imagens do catálogo no S3, como nas telas do app */
import { Icon, type IconName } from '@/components/dashboard/icons';
import { Card, CardHeader } from '@/components/dashboard/overview/ui';
import { formatCurrency } from '@/lib/utils/format';
import { IPhone } from './IPhone';

// Demonstrações da seção de funcionalidades. Cada uma reproduz o layout da tela real correspondente
// (mesmos rótulos e componentes), sem chamar a API. Produtos, fotos e preços sugeridos vêm do
// catálogo (prisma/seed); vendas, estoque e kits são exemplos, sinalizados na própria seção.

const CATALOG = 'https://revendaja-catalogo.s3.us-east-2.amazonaws.com/catalog';

const PRODUCTS = {
  essencial: { brand: 'Natura', name: 'Essencial desodorante parfum feminino 90ml', price: 322.9, image: `${CATALOG}/1/103349-small.jpg` },
  malbec: { brand: 'O Boticário', name: 'Malbec Noir Desodorante Colônia 100ml', price: null, image: `${CATALOG}/7/28922-small.jpg` },
  farAway: { brand: 'Avon', name: 'Far Away Glamour Desodorante Spray 100ml', price: 49.99, image: `${CATALOG}/2/135752-small.jpg` },
  kaiak: { brand: 'Natura', name: 'Kaiak desodorante colônia masculino 100ml', price: 189.9, image: `${CATALOG}/1/108400-small.jpg` },
  hidratante: { brand: 'Natura', name: 'Tododia hidratante corporal manga 150ml', price: 42.32, image: `${CATALOG}/1/103593-small.jpg` },
  sabonete: { brand: 'Natura', name: 'Sabonete em barra Tododia capim limão 90g', price: 27.92, image: `${CATALOG}/1/109163-small.jpg` },
};

type Product = (typeof PRODUCTS)[keyof typeof PRODUCTS];

function Photo({ product, className }: { product: Product; className: string }) {
  return <img src={product.image} alt="" loading="lazy" className={`shrink-0 rounded-xl bg-white object-contain ${className}`} />;
}

// Moldura comum: uma janela do sistema com o título da tela.
function Window({ title, icon, children }: { title: string; icon: IconName; children: React.ReactNode }) {
  return (
    <div className="w-full overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-[0_24px_48px_-28px_rgba(26,27,37,0.35)]">
      <div className="flex items-center gap-2.5 border-b border-ink-100 px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-50 text-primary-500">
          <Icon name={icon} size={16} />
        </span>
        <p className="text-sm font-semibold text-ink-900">{title}</p>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export function CatalogDemo() {
  const rows = [PRODUCTS.essencial, PRODUCTS.malbec, PRODUCTS.farAway, PRODUCTS.kaiak];
  return (
    <Window title="Novo produto" icon="plus">
      <div className="flex h-10 items-center gap-2 rounded-xl border border-ink-200 px-3 text-xs text-ink-400">
        <Icon name="search" size={15} />
        <span className="truncate">Buscar por nome ou código de barras...</span>
      </div>

      <div className="mt-3 flex gap-2 overflow-hidden">
        {['Todas', 'Natura', 'O Boticário', 'Avon', 'Eudora', 'Jequiti'].map((brand, index) => (
          <span
            key={brand}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              index === 0 ? 'bg-primary-500 text-white' : 'border border-ink-200 text-ink-500'
            }`}
          >
            {brand}
          </span>
        ))}
      </div>

      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((product, index) => (
          <li key={product.name} className="flex items-center gap-3 rounded-2xl border border-ink-100 p-2.5">
            <Photo product={product} className="h-12 w-12" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[10px] font-bold uppercase text-primary-600">
                {product.brand}
                {product.price !== null && (
                  <span className="font-semibold normal-case text-ink-400">{`  ·  ${formatCurrency(product.price)}`}</span>
                )}
              </span>
              <span className="line-clamp-2 text-sm font-bold leading-snug text-ink-900">{product.name}</span>
            </span>
            {index === 2 ? (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-bold text-success">
                <Icon name="check" size={11} strokeWidth={3} />
                Na loja
              </span>
            ) : (
              <Icon name="chevronDown" size={18} className="shrink-0 -rotate-90 text-ink-400" />
            )}
          </li>
        ))}
      </ul>
    </Window>
  );
}

export function AssistantDemo() {
  return (
    <Window title="Assistente" icon="sparkle">
      <div className="flex flex-col gap-3 rounded-2xl bg-ink-50 p-3">
        <p className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-primary-500 px-4 py-2.5 text-sm text-white">
          Quais produtos estão em falta?
        </p>
        <p className="max-w-[90%] self-start rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm leading-5 text-ink-900">
          Encontrei 1 produto sem estoque na sua loja:
        </p>
        <div className="flex w-44 items-center gap-2.5 rounded-2xl border border-ink-100 bg-white p-2.5">
          <Photo product={PRODUCTS.kaiak} className="h-14 w-10" />
          <span className="min-w-0">
            <span className="block text-xs text-ink-400">Natura</span>
            <span className="line-clamp-2 text-xs font-semibold text-ink-900">Kaiak masculino 100ml</span>
            <span className="block text-xs font-semibold text-danger">Em falta</span>
          </span>
        </div>
        <p className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-primary-500 px-4 py-2.5 text-sm text-white">
          Adicione 3 unidades ao estoque
        </p>
        <div className="max-w-sm rounded-2xl border border-primary-200 bg-white p-3">
          <p className="text-sm font-semibold text-ink-900">Adicionar 3 unidades de Kaiak masculino ao estoque</p>
          <div className="mt-3 flex gap-3">
            <span className="flex h-9 flex-1 items-center justify-center rounded-lg border border-ink-200 text-sm font-semibold text-ink-700">
              Cancelar
            </span>
            <span className="flex h-9 flex-1 items-center justify-center rounded-lg bg-primary-500 text-sm font-semibold text-white">
              Confirmar
            </span>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex h-11 flex-1 items-center rounded-2xl border border-ink-200 px-4 text-sm text-ink-400">
          Escreva sua pergunta…
        </span>
        <span className="flex h-11 items-center rounded-full bg-primary-500 px-5 text-sm font-semibold text-white">Enviar</span>
      </div>
    </Window>
  );
}

export function OffersDemo() {
  return (
    <Window title="Editar produto" icon="edit">
      <div className="flex items-center gap-3">
        <Photo product={PRODUCTS.kaiak} className="h-16 w-16 border border-ink-100" />
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase text-primary-600">Natura</p>
          <p className="truncate text-sm font-bold text-ink-900">{PRODUCTS.kaiak.name}</p>
          <p className="text-xs text-ink-400">
            <span className="text-lg font-extrabold text-danger">{formatCurrency(159.9)}</span>{' '}
            <span className="line-through">{formatCurrency(189.9)}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 rounded-2xl border border-ink-100 p-4">
        <p className="text-xs font-semibold text-ink-600">Preço promocional</p>
        <p className="mt-1.5 flex h-10 items-center gap-2 rounded-xl border border-ink-200 px-3 text-sm text-ink-900">
          <span className="text-ink-400">R$</span> 159,90
        </p>
        <p className="mb-1.5 mt-3 text-xs font-semibold text-ink-600">Validade</p>
        <div className="flex flex-wrap gap-2">
          {['Até amanhã', '3 dias', '7 dias', '15 dias'].map((label) => (
            <span
              key={label}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                label === '7 dias' ? 'bg-primary-500 text-white' : 'bg-ink-50 text-ink-600'
              }`}
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-3 rounded-2xl border border-ink-100 p-4">
        <p className="text-sm font-semibold text-ink-900">Categoria</p>
        <p className="mt-2 flex h-10 items-center justify-between rounded-lg border border-ink-200 px-3 text-sm text-ink-900">
          Perfumes masculinos
          <Icon name="chevronDown" size={16} className="text-ink-400" />
        </p>
        <div className="mt-2 flex items-center gap-2">
          <span className="flex h-9 flex-1 items-center rounded-lg border border-ink-200 px-3 text-xs text-ink-400">
            Criar nova categoria
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-500 text-white">
            <Icon name="check" size={16} strokeWidth={3} />
          </span>
        </div>
      </div>
    </Window>
  );
}

export function KitsDemo() {
  const parts = [
    { product: PRODUCTS.hidratante, quantity: 1 },
    { product: PRODUCTS.sabonete, quantity: 2 },
  ];
  return (
    <Window title="Cadastro manual" icon="box">
      <div className="rounded-2xl border border-ink-100 p-4">
        <p className="text-xs font-semibold text-ink-600">Nome do produto</p>
        <p className="mt-1.5 flex h-10 items-center rounded-xl border border-ink-200 px-3 text-sm text-ink-900">
          Cesta Dia das Mães
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {[
            { label: 'Preço de venda', value: '89,90' },
            { label: 'Preço de custo (opcional)', value: '62,00' },
          ].map((field) => (
            <div key={field.label}>
              <p className="truncate text-xs font-semibold text-ink-600">{field.label}</p>
              <p className="mt-1.5 flex h-10 items-center gap-2 rounded-xl border border-ink-200 px-3 text-sm text-ink-900">
                <span className="text-ink-400">R$</span> {field.value}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3 rounded-2xl border border-ink-100 p-4">
        <p className="text-sm font-semibold text-ink-900">O que vem junto (opcional)</p>
        <p className="mt-1 text-xs text-ink-400">Ao vender, o estoque de cada um é debitado junto.</p>
        <ul className="mt-3 divide-y divide-ink-100 rounded-xl border border-ink-100">
          {parts.map(({ product, quantity }) => (
            <li key={product.name} className="flex items-center gap-3 p-2.5">
              <Photo product={product} className="h-10 w-10" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-800">{product.name}</span>
              <span className="flex items-center gap-2.5 rounded-full bg-ink-50 px-2.5 py-1 text-xs font-semibold text-ink-700">
                <Icon name="minus" size={12} />
                {quantity}
                <Icon name="plus" size={12} />
              </span>
            </li>
          ))}
        </ul>
        <span className="mt-3 flex h-10 items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 text-xs font-semibold text-ink-700">
          <Icon name="plus" size={14} />
          Adicionar produto
        </span>
      </div>
    </Window>
  );
}

export function ReportsDemo() {
  const kpis: { icon: IconName; label: string; value: string; tone: string }[] = [
    { icon: 'chart', label: 'Total vendido', value: formatCurrency(1280), tone: 'text-ink-900' },
    { icon: 'cash', label: 'Recebido', value: formatCurrency(1090), tone: 'text-success' },
    { icon: 'receipt', label: 'A receber', value: formatCurrency(190), tone: 'text-warning' },
    { icon: 'chartLine', label: 'Lucro', value: formatCurrency(384), tone: 'text-ink-900' },
  ];
  const top = [
    { product: PRODUCTS.farAway, units: 8, revenue: 399.92 },
    { product: PRODUCTS.hidratante, units: 5, revenue: 211.6 },
  ];
  return (
    <Window title="Relatórios" icon="chart">
      <div className="grid grid-cols-2 gap-2.5">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="!p-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-ink-400">
              <Icon name={kpi.icon} size={14} />
              {kpi.label}
            </p>
            <p className={`mt-1 text-lg font-extrabold tracking-tight ${kpi.tone}`}>{kpi.value}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-2.5 !p-3">
        <CardHeader title="Produtos mais vendidos" right={<Icon name="box" size={15} className="text-ink-400" />} />
        <ul className="mt-2 flex flex-col gap-2">
          {top.map(({ product, units, revenue }, index) => (
            <li key={product.name} className="flex items-center gap-3">
              <span className="w-5 text-center text-[11px] font-semibold text-ink-300">{index + 1}º</span>
              <Photo product={product} className="h-10 w-10" />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="flex justify-between gap-2 text-[13px] font-semibold">
                  <span className="truncate text-ink-900">{product.name}</span>
                  <span className="shrink-0 text-success">{formatCurrency(revenue)}</span>
                </span>
                <span className="mt-1.5 block h-1.5 rounded-full bg-ink-50">
                  <span className="block h-full rounded-full bg-primary-500" style={{ width: `${(units / 8) * 100}%` }} />
                </span>
                <span className="mt-1 block text-[11px] text-ink-400">{units} unidades</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="mt-2.5 !p-3">
        <CardHeader title="Produtos parados" right={<Icon name="bell" size={15} className="text-ink-400" />} />
        <div className="mt-2 flex items-center gap-3">
          <Photo product={PRODUCTS.sabonete} className="h-10 w-10" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13px] font-semibold text-ink-900">{PRODUCTS.sabonete.name}</span>
            <span className="text-[11px] text-warning">Nunca vendido</span>
          </span>
          <span className="text-[11px] text-ink-400">4 em estoque</span>
        </div>
      </Card>
    </Window>
  );
}

export function DevicesDemo() {
  return (
    <div className="relative w-full pb-10 pr-6 sm:pr-16">
      {/* Site: painel com o menu lateral. */}
      <div className="overflow-hidden rounded-2xl border border-ink-100 bg-canvas shadow-[0_24px_48px_-28px_rgba(26,27,37,0.35)]">
        <div className="flex items-center gap-1.5 border-b border-ink-100 bg-white px-3 py-2">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="h-2 w-2 rounded-full bg-ink-200" />
          ))}
          <span className="ml-2 text-[10px] font-medium text-ink-400">Revendaja no computador</span>
        </div>
        <div className="flex">
          <div className="hidden w-32 shrink-0 flex-col gap-1 p-2.5 sm:flex">
            <img src="/logo.png" alt="" className="mb-1 h-7 w-7 object-contain" />
            {(
              [
                ['grid', 'Painel'],
                ['box', 'Meus produtos'],
                ['receipt', 'Vendas'],
                ['chart', 'Relatórios'],
                ['store', 'Minha loja'],
              ] as [IconName, string][]
            ).map(([icon, label], index) => (
              <span
                key={label}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] font-medium ${
                  index === 0 ? 'bg-white font-semibold text-ink-900 shadow-sm' : 'text-ink-500'
                }`}
              >
                <Icon name={icon} size={12} className={index === 0 ? 'text-primary-500' : ''} />
                {label}
              </span>
            ))}
          </div>
          <div className="flex min-h-64 flex-1 flex-col gap-2.5 bg-white p-3">
            <p className="text-sm font-semibold text-ink-900">Painel</p>
            <div className="rounded-xl border border-ink-100 p-3">
              <p className="text-[10px] text-ink-400">Faturamento do mês</p>
              <p className="text-xl font-extrabold text-ink-900">{formatCurrency(1280)}</p>
            </div>
            <div className="rounded-xl border border-ink-100 p-3">
              <p className="text-[10px] text-ink-400">Meta de vendas</p>
              <div className="mt-2 h-1.5 rounded-full bg-ink-50">
                <div className="h-full w-[64%] rounded-full bg-primary-500" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* App: tela inicial, no iPhone. */}
      <IPhone className="!absolute bottom-0 right-0 w-32 sm:w-40">
        <div className="flex flex-1 flex-col px-[1.2em] pt-[0.8em]">
          <p className="text-[1.6em] font-bold">Início</p>
          <div className="mt-[0.8em] rounded-[1.4em] bg-ink-50 p-[1.1em]">
            <p className="text-[1.15em] text-ink-400">Faturamento do mês</p>
            <p className="text-[2.1em] font-extrabold leading-tight">{formatCurrency(1280)}</p>
          </div>
          <p className="mt-[1em] text-[1.3em] font-semibold">Ações Rápidas</p>
          <div className="mt-[0.6em] grid grid-cols-2 gap-[0.6em]">
            {(
              [
                ['cart', 'Nova Venda'],
                ['plus', 'Novo Produto'],
              ] as [IconName, string][]
            ).map(([icon, label]) => (
              <span key={label} className="rounded-[1em] border border-ink-100 p-[0.8em]">
                <Icon name={icon} size={16} className="mb-[0.6em] h-[1.8em] w-[1.8em] text-primary-500" />
                <span className="block text-[1.1em] font-semibold leading-tight">{label}</span>
              </span>
            ))}
          </div>
          <div className="mt-auto flex items-center justify-between border-t border-ink-100 pt-[0.8em] text-ink-400">
            <Icon name="grid" className="h-[1.8em] w-[1.8em] text-primary-500" />
            <Icon name="box" className="h-[1.8em] w-[1.8em]" />
            <span className="flex h-[3.4em] w-[3.4em] items-center justify-center rounded-full bg-primary-500 text-white">
              <Icon name="plus" className="h-[1.8em] w-[1.8em]" />
            </span>
            <Icon name="chart" className="h-[1.8em] w-[1.8em]" />
            <Icon name="menu" className="h-[1.8em] w-[1.8em]" />
          </div>
        </div>
      </IPhone>
    </div>
  );
}

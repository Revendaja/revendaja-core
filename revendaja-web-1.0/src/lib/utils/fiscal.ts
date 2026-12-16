import type {
  FiscalInvoice,
  FiscalInvoiceStatus,
  FiscalModel,
  FiscalPrintFormat,
  FiscalRecipient,
  FiscalRegime,
} from '../api/types';

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

export const MODEL_LABEL: Record<FiscalModel, string> = { nfce: 'NFC-e', nfe: 'NF-e' };

export const REGIME_OPTIONS: { value: FiscalRegime; label: string }[] = [
  { value: 'mei', label: 'MEI' },
  { value: 'simples_nacional', label: 'Simples Nacional' },
  { value: 'simples_excesso', label: 'Simples Nacional com excesso de sublimite' },
  { value: 'regime_normal', label: 'Regime normal (Lucro Presumido ou Real)' },
];

export const STATUS_META: Record<FiscalInvoiceStatus, { label: string; className: string }> = {
  pending: { label: 'Na fila', className: 'bg-ink-100 text-ink-600' },
  processing: { label: 'Em emissão', className: 'bg-primary-50 text-primary-700' },
  authorized: { label: 'Autorizada', className: 'bg-success-soft text-success' },
  action_required: { label: 'Precisa de atenção', className: 'bg-warning-soft text-warning' },
  rejected: { label: 'Recusada', className: 'bg-danger-soft text-danger' },
  denied: { label: 'Denegada', className: 'bg-danger-soft text-danger' },
  cancelled: { label: 'Cancelada', className: 'bg-ink-100 text-ink-500' },
};

// Nota que ocupa a venda: enquanto houver uma assim, não se emite outra.
export function isAlive(invoice: Pick<FiscalInvoice, 'status'>): boolean {
  return invoice.status === 'pending' || invoice.status === 'processing' || invoice.status === 'authorized';
}

// --- Documentos ----------------------------------------------------------------

export function normalizeDocument(value: string): string {
  return value.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function checkDigit(values: number[], weights: number[]): number {
  const rest = values.reduce((sum, value, index) => sum + value * weights[index], 0) % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function isValidCpf(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const digits = [...value].map(Number);
  return (
    checkDigit(digits.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[9] &&
    checkDigit(digits.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[10]
  );
}

// Aceita também o CNPJ alfanumérico: cada caractere vale o código ASCII menos 48.
export function isValidCnpj(value: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(value) || /^(.)\1{13}$/.test(value)) return false;
  const values = [...value].map((char) => char.charCodeAt(0) - 48);
  return (
    checkDigit(values.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === values[12] &&
    checkDigit(values.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === values[13]
  );
}

export function isValidTaxId(value: string): boolean {
  return value.length === 11 ? isValidCpf(value) : isValidCnpj(value);
}

export function formatTaxId(value: string): string {
  if (value.length === 11) return value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (value.length === 14) return value.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, '$1.$2.$3/$4-$5');
  return value;
}

// --- Formulário do destinatário --------------------------------------------------

export type RecipientForm = {
  document: string;
  name: string;
  email: string;
  withAddress: boolean;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
};

export function recipientToForm(recipient: FiscalRecipient | null): RecipientForm {
  const address = recipient?.address;
  return {
    document: recipient?.document ? formatTaxId(recipient.document) : '',
    name: recipient?.name ?? '',
    email: recipient?.email ?? '',
    withAddress: Boolean(address),
    zipCode: address?.zipCode ?? '',
    street: address?.street ?? '',
    number: address?.number ?? '',
    complement: address?.complement ?? '',
    district: address?.district ?? '',
    city: address?.city ?? '',
    state: address?.state ?? '',
  };
}

type RecipientResult = { ok: true; recipient: FiscalRecipient | null } | { ok: false; error: string };

// Confere o que a pessoa digitou e devolve o destinatário no formato da API (null = sem identificação).
export function parseRecipient(form: RecipientForm, model: FiscalModel): RecipientResult {
  const document = normalizeDocument(form.document);
  if (document && !isValidTaxId(document)) return { ok: false, error: 'CPF ou CNPJ inválido. Confira os números.' };

  const name = form.name.trim();
  const email = form.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'E-mail inválido.' };

  const needsAddress = model === 'nfe' || form.withAddress;
  if (!needsAddress) {
    if (!document) return { ok: true, recipient: null };
    return { ok: true, recipient: { document, name: name || null, email: email || null } };
  }

  if (!document) return { ok: false, error: 'Informe o CPF ou CNPJ do cliente.' };
  if (name.length < 2) return { ok: false, error: 'Informe o nome completo do cliente.' };
  const zipCode = form.zipCode.replace(/\D/g, '');
  if (zipCode.length !== 8) return { ok: false, error: 'O CEP tem 8 números.' };
  const address = {
    zipCode,
    street: form.street.trim(),
    number: form.number.trim(),
    complement: form.complement.trim() || null,
    district: form.district.trim(),
    city: form.city.trim(),
    state: form.state,
  };
  if (!address.street || !address.number || !address.district || !address.city || !address.state) {
    return { ok: false, error: 'Preencha o endereço completo: rua, número, bairro, cidade e estado.' };
  }
  return { ok: true, recipient: { document, name, email: email || null, address } };
}

// --- Arquivos --------------------------------------------------------------------

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // O navegador ainda precisa da URL por um instante para começar o download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const PAGE_STYLE: Record<FiscalPrintFormat, string> = {
  mm80: '@page{size:80mm auto;margin:2mm}',
  mm58: '@page{size:58mm auto;margin:1mm}@media print{body{zoom:.72}}',
  a4: '@page{size:A4;margin:10mm}',
};

export function withPrintFormat(html: string, format: FiscalPrintFormat): string {
  const style = `<style>${PAGE_STYLE[format]}</style>`;
  return html.includes('</head>') ? html.replace('</head>', `${style}</head>`) : style + html;
}

// Imprime o DANFE em HTML num iframe escondido. O HTML vem do emissor, então o iframe não roda
// scripts (sandbox sem allow-scripts); só pode abrir a janela de impressão.
export function printHtml(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

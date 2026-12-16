'use client';

import { UFS, type RecipientForm } from '@/lib/utils/fiscal';
import type { FiscalModel } from '@/lib/api/types';
import { Field, TextInput, ToggleRow } from '@/components/products/FormParts';

// Dados do cliente na nota. Na NFC-e tudo é opcional (CPF na nota); na NF-e, e na NFC-e de uma
// entrega, documento, nome e endereço são obrigatórios.
export function RecipientFields({
  model,
  value,
  onChange,
  disabled,
}: {
  model: FiscalModel;
  value: RecipientForm;
  onChange: (value: RecipientForm) => void;
  disabled?: boolean;
}) {
  const set = (changes: Partial<RecipientForm>) => onChange({ ...value, ...changes });
  const showAddress = model === 'nfe' || value.withAddress;
  const required = showAddress;

  return (
    <div className="flex flex-col gap-3">
      <Field label={required ? 'CPF ou CNPJ do cliente' : 'CPF ou CNPJ na nota (opcional)'}>
        <TextInput
          value={value.document}
          onChange={(document) => set({ document })}
          aria-label="CPF ou CNPJ do cliente"
          placeholder="000.000.000-00"
          maxLength={18}
          disabled={disabled}
        />
      </Field>
      <Field label={required ? 'Nome completo ou razão social' : 'Nome (opcional)'}>
        <TextInput
          value={value.name}
          onChange={(name) => set({ name })}
          aria-label="Nome do cliente na nota"
          maxLength={60}
          disabled={disabled}
        />
      </Field>

      {model === 'nfce' && (
        <ToggleRow
          title="É uma venda com entrega"
          description="A nota de entrega em casa precisa do endereço do cliente."
          checked={value.withAddress}
          onChange={(withAddress) => set({ withAddress })}
          disabled={disabled}
        />
      )}

      {showAddress && (
        <>
          <Field label="E-mail (opcional)">
            <TextInput
              type="email"
              value={value.email}
              onChange={(email) => set({ email })}
              aria-label="E-mail do cliente"
              maxLength={120}
              disabled={disabled}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="CEP">
              <TextInput
                value={value.zipCode}
                onChange={(zipCode) => set({ zipCode })}
                aria-label="CEP"
                inputMode="numeric"
                maxLength={9}
                disabled={disabled}
              />
            </Field>
            <Field label="Número">
              <TextInput
                value={value.number}
                onChange={(number) => set({ number })}
                aria-label="Número"
                maxLength={60}
                disabled={disabled}
              />
            </Field>
          </div>
          <Field label="Rua">
            <TextInput value={value.street} onChange={(street) => set({ street })} aria-label="Rua" maxLength={60} disabled={disabled} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bairro">
              <TextInput value={value.district} onChange={(district) => set({ district })} aria-label="Bairro" maxLength={60} disabled={disabled} />
            </Field>
            <Field label="Complemento (opcional)">
              <TextInput value={value.complement} onChange={(complement) => set({ complement })} aria-label="Complemento" maxLength={60} disabled={disabled} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Field label="Cidade">
                <TextInput value={value.city} onChange={(city) => set({ city })} aria-label="Cidade" maxLength={60} disabled={disabled} />
              </Field>
            </div>
            <Field label="Estado">
              <select
                value={value.state}
                onChange={(event) => set({ state: event.target.value })}
                aria-label="Estado"
                disabled={disabled}
                className="h-11 w-full rounded-xl border border-ink-200 bg-white px-2 text-sm text-ink-900 outline-none transition focus:border-primary-500 disabled:opacity-60"
              >
                <option value="">UF</option>
                {UFS.map((uf) => (
                  <option key={uf}>{uf}</option>
                ))}
              </select>
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

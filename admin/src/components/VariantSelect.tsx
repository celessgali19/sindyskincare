// Buscador de presentaciones por nombre, SKU o código de barras.
import { useState } from 'react';
import { Select } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useApi } from '../lib/hooks';
import { qs } from '../lib/api';

export interface VariantOption { id: number; sku: string; presentation: string; price: string; finalPrice: string; stock: { available: number; sellable: number }; productName: string }

export function VariantSelect({ value, onChange, label = 'Producto', excludeKits }: { value: number | null; onChange: (id: number | null, v?: VariantOption) => void; label?: string; excludeKits?: boolean }) {
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const { data } = useApi<{ items: any[] }>(`/admin/products${qs({ q: debounced, pageSize: 30 })}`);
  const options: VariantOption[] = (data?.items ?? [])
    .filter((p) => !excludeKits || !p.isKit)
    .flatMap((p) => p.variants.map((v: any) => ({ ...v, productName: p.name })));
  return (
    <Select
      label={label}
      placeholder="Busca por nombre, SKU o código de barras"
      searchable
      clearable
      filter={({ options }) => options}
      searchValue={search}
      onSearchChange={setSearch}
      data={options.map((o) => ({ value: String(o.id), label: `${o.productName} · ${o.presentation} (${o.sku}) · disp. ${o.stock.available}` }))}
      value={value ? String(value) : null}
      onChange={(v) => onChange(v ? Number(v) : null, options.find((o) => String(o.id) === v))}
      nothingFoundMessage="Sin resultados"
    />
  );
}

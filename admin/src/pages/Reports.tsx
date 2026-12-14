import { useState } from 'react';
import { Alert, Button, Group, Paper, SimpleGrid, Table, Tabs, Text, NumberInput, ScrollArea, Badge } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconDownload } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { download, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { PageHeader } from '../components/ui';
import { q, toISODate } from '../lib/format';

const Stat = ({ label, value }: { label: string; value: string | number }) => (
  <Paper withBorder p="sm"><Text size="xs" c="dimmed">{label}</Text><Text fw={700} fz="lg">{value}</Text></Paper>
);

/** Aviso cuando hay lotes sin costo: esas unidades no se cuentan como Q0. */
const MissingCost = ({ units, what }: { units?: number; what: string }) =>
  units ? <Alert color="orange" variant="light" mb="md">{units} {units === 1 ? 'unidad' : 'unidades'} sin costo registrado: {what} Regístralo en Inventario &gt; Lotes (filtro "Sin costo").</Alert> : null;
const sinCosto = (n?: number) => (n ? <Badge color="orange" variant="light">Sin costo ({n})</Badge> : null);

function SimpleTable({ cols, rows, empty = 'Sin datos en el periodo' }: { cols: { label: string; render: (r: any) => any }[]; rows?: any[]; empty?: string }) {
  return (
    <ScrollArea>
      <Table striped miw={700}>
        <Table.Thead><Table.Tr>{cols.map((c) => <Table.Th key={c.label}>{c.label}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{rows?.map((r, i) => <Table.Tr key={i}>{cols.map((c) => <Table.Td key={c.label}>{c.render(r)}</Table.Td>)}</Table.Tr>)}</Table.Tbody>
      </Table>
      {rows && !rows.length && <Text c="dimmed" ta="center" py="md">{empty}</Text>}
    </ScrollArea>
  );
}

export default function ReportsPage() {
  const [range, setRange] = useState<[Date | null, Date | null]>([dayjs().startOf('month').toDate(), new Date()]);
  const [days, setDays] = useState<number | string>('');
  const params = { from: toISODate(range[0]), to: toISODate(range[1]) };
  const { data: sales } = useApi<any>(`/admin/reports/sales${qs(params)}`);
  const { data: expiring } = useApi<any>(`/admin/reports/expiring${qs({ days })}`);
  const { data: value } = useApi<any>('/admin/reports/inventory-value');
  const { data: shrink } = useApi<any>(`/admin/reports/shrinkage${qs(params)}`);
  const xls = (name: string, p: Record<string, unknown> = {}) => (
    <Button size="xs" variant="light" leftSection={<IconDownload size={14} />} onClick={() => download(`/admin/reports/${name}${qs({ ...p, format: 'xlsx' })}`)}>Exportar a Excel</Button>
  );
  const s = sales?.summary;
  return (
    <>
      <PageHeader title="Reportes" description="La venta se cuenta cuando el pedido se despacha. La ganancia usa el costo real del lote vendido." />
      <Tabs defaultValue="sales">
        <Tabs.List mb="md">
          <Tabs.Tab value="sales">Ventas y ganancias</Tabs.Tab>
          <Tabs.Tab value="expiring">Por vencer</Tabs.Tab>
          <Tabs.Tab value="value">Valor del inventario</Tabs.Tab>
          <Tabs.Tab value="shrink">Mermas</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="sales">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="md">
              <DatePickerInput type="range" label="Periodo" valueFormat="DD/MM/YYYY" value={range} onChange={setRange} w={280} />
              {xls('sales', params)}
            </Group>
            <MissingCost units={s?.unitsWithoutCost} what="no suman al costo y la ganancia queda pendiente hasta tener todos los costos." />
            {s && (
              <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} mb="md">
                <Stat label="Pedidos" value={s.orders} />
                <Stat label="Unidades" value={s.units} />
                <Stat label={s.returned > 0 ? `Ventas (ya restadas devoluciones por ${q(s.returned)})` : 'Ventas'} value={q(s.revenue)} />
                <Stat label="Descuentos" value={q(s.discounts)} />
                <Stat label="Costo" value={q(s.cost)} />
                <Stat label={s.grossProfit == null ? 'Ganancia bruta (pendiente: faltan costos)' : 'Ganancia bruta'} value={q(s.grossProfit)} />
              </SimpleGrid>
            )}
            <SimpleTable rows={sales?.rows} cols={[
              { label: 'Producto', render: (r) => `${r.product} · ${r.presentation}` }, { label: 'SKU', render: (r) => r.sku }, { label: 'Unidades', render: (r) => r.units },
              { label: 'Ventas', render: (r) => q(r.revenue) }, { label: 'Costo', render: (r) => <Group gap={4} wrap="nowrap">{q(r.cost)}{sinCosto(r.unitsWithoutCost)}</Group> }, { label: 'Ganancia', render: (r) => q(r.profit) }, { label: 'Margen', render: (r) => (r.margin == null ? '—' : `${r.margin}%`) },
            ]} />
          </Paper>
        </Tabs.Panel>
        <Tabs.Panel value="expiring">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="md" align="flex-end">
              <NumberInput label="Vencen en los próximos (días)" placeholder={String(expiring?.days ?? 60)} min={1} max={730} value={days} onChange={setDays} w={240} />
              <Group><Text size="sm">Costo en riesgo: <b>{q(expiring?.totalCostAtRisk)}</b></Text>{xls('expiring', { days })}</Group>
            </Group>
            <MissingCost units={expiring?.unitsWithoutCost} what="no suman al costo en riesgo." />
            <SimpleTable rows={expiring?.rows} empty="Nada por vencer" cols={[
              { label: 'Producto', render: (r) => `${r.product} · ${r.presentation}` }, { label: 'SKU', render: (r) => r.sku }, { label: 'Lote', render: (r) => r.lot },
              { label: 'Vence', render: (r) => dayjs(r.expiresAt).format('DD/MM/YYYY') }, { label: 'Días', render: (r) => <Badge color={r.daysLeft < 0 ? 'red' : r.daysLeft <= 30 ? 'orange' : 'yellow'}>{r.daysLeft}</Badge> },
              { label: 'Unidades', render: (r) => r.units }, { label: 'Costo en riesgo', render: (r) => (r.costAtRisk == null ? sinCosto(r.units) : q(r.costAtRisk)) },
            ]} />
          </Paper>
        </Tabs.Panel>
        <Tabs.Panel value="value">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="md">
              <Group><Stat label="Unidades" value={value?.totals.units ?? '—'} /><Stat label="Valor a costo" value={q(value?.totals.costValue)} /><Stat label="Valor a precio de venta" value={q(value?.totals.retailValue)} /></Group>
              {xls('inventory-value')}
            </Group>
            <MissingCost units={value?.totals.unitsWithoutCost} what="el valor a costo solo incluye las unidades con costo." />
            <SimpleTable rows={value?.rows} empty="Sin existencias" cols={[
              { label: 'Producto', render: (r) => `${r.product} · ${r.presentation}` }, { label: 'SKU', render: (r) => r.sku }, { label: 'Unidades', render: (r) => r.units },
              { label: 'Valor a costo', render: (r) => <Group gap={4} wrap="nowrap">{r.costValue == null ? null : q(r.costValue)}{sinCosto(r.unitsWithoutCost)}</Group> }, { label: 'Valor a precio de venta', render: (r) => q(r.retailValue) },
            ]} />
          </Paper>
        </Tabs.Panel>
        <Tabs.Panel value="shrink">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="md">
              <DatePickerInput type="range" label="Periodo" valueFormat="DD/MM/YYYY" value={range} onChange={setRange} w={280} />
              <Group><Text size="sm">Costo total: <b>{q(shrink?.totalCost)}</b></Text>{xls('shrinkage', params)}</Group>
            </Group>
            <MissingCost units={shrink?.unitsWithoutCost} what="no suman al costo de mermas." />
            <SimpleTable rows={shrink?.rows} empty="Sin mermas en el periodo" cols={[
              { label: 'Fecha', render: (r) => dayjs(r.date).format('DD/MM/YYYY') }, { label: 'Producto', render: (r) => `${r.product} · ${r.presentation}` }, { label: 'Lote', render: (r) => r.lot },
              { label: 'Unidades', render: (r) => r.units }, { label: 'Costo', render: (r) => (r.cost == null ? sinCosto(r.units) : q(r.cost)) }, { label: 'Motivo', render: (r) => r.reason }, { label: 'Usuario', render: (r) => r.user },
            ]} />
          </Paper>
        </Tabs.Panel>
      </Tabs>
    </>
  );
}

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Grid, Group, NumberInput, Pagination, Paper, SegmentedControl, Select, Stack, Table, Tabs, Text, TextInput, Textarea, ScrollArea, Alert } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useDebouncedValue } from '@mantine/hooks';
import { api, qs } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { PageHeader } from '../components/ui';
import { VariantSelect } from '../components/VariantSelect';
import { LotExpiry } from '../components/LotExpiry';
import { LotCost } from '../components/LotCost';
import { dateOnly, dateTime, MOVEMENT, toISODate } from '../lib/format';

export default function InventoryPage() {
  const [params] = useSearchParams();
  const initialVariant = params.get('variantId') ? Number(params.get('variantId')) : null;
  return (
    <>
      <PageHeader title="Inventario" description="Entradas por compra, ajustes manuales y lotes con vencimiento" />
      <Tabs defaultValue="entry" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="entry">Registrar entrada</Tabs.Tab>
          <Tabs.Tab value="adjust">Ajuste manual</Tabs.Tab>
          <Tabs.Tab value="lots">Lotes</Tabs.Tab>
          <Tabs.Tab value="moves">Historial</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="entry"><EntryForm initialVariant={initialVariant} /></Tabs.Panel>
        <Tabs.Panel value="adjust"><AdjustForm initialVariant={initialVariant} /></Tabs.Panel>
        <Tabs.Panel value="lots"><LotsTable /></Tabs.Panel>
        <Tabs.Panel value="moves"><MovementsTable /></Tabs.Panel>
      </Tabs>
    </>
  );
}

function EntryForm({ initialVariant }: { initialVariant: number | null }) {
  const blank = { variantId: initialVariant, quantity: '', unitCost: '', lotCode: '', expiresAt: null as Date | null, supplierId: null as string | null, notes: '' };
  const [f, setF] = useState(blank);
  const { data: suppliers = [] } = useApi<any[]>('/admin/inventory/suppliers');
  const [newSupplier, setNewSupplier] = useState('');
  const save = useAction((b: any) => api.post('/admin/inventory/entries', b), { success: 'Entrada registrada', invalidate: ['/admin/inventory', '/admin/products', '/admin/dashboard'] });
  const addSupplier = useAction((name: string) => api.post<any>('/admin/inventory/suppliers', { name }), { success: 'Proveedor agregado', invalidate: ['/admin/inventory/suppliers'] });
  return (
    <Paper withBorder p="md" maw={720}>
      <Text size="sm" c="dimmed" mb="md">Cada entrada crea un lote con su costo y fecha de vencimiento. Si aún no sabes el costo déjalo vacío: lo registras después en la pestaña Lotes. Para muchas filas a la vez usa la carga desde Excel.</Text>
      <Stack>
        <VariantSelect value={f.variantId} onChange={(id) => setF({ ...f, variantId: id })} />
        <Grid>
          <Grid.Col span={{ base: 6, sm: 3 }}><NumberInput label="Cantidad" min={1} value={f.quantity} onChange={(v) => setF({ ...f, quantity: String(v) })} /></Grid.Col>
          <Grid.Col span={{ base: 6, sm: 3 }}><NumberInput label="Costo unitario (Q)" placeholder="Pendiente" description="Opcional" min={0} decimalScale={2} value={f.unitCost} onChange={(v) => setF({ ...f, unitCost: String(v) })} /></Grid.Col>
          <Grid.Col span={{ base: 6, sm: 3 }}><TextInput label="Lote" placeholder="Automático" value={f.lotCode} onChange={(e) => setF({ ...f, lotCode: e.currentTarget.value })} /></Grid.Col>
          <Grid.Col span={{ base: 6, sm: 3 }}><DateInput label="Vencimiento" clearable valueFormat="DD/MM/YYYY" value={f.expiresAt} onChange={(v) => setF({ ...f, expiresAt: v })} /></Grid.Col>
        </Grid>
        <Group align="flex-end">
          <Select label="Proveedor (opcional)" clearable searchable data={suppliers.map((s) => ({ value: String(s.id), label: s.name }))} value={f.supplierId} onChange={(v) => setF({ ...f, supplierId: v })} style={{ flex: 1 }} />
          <TextInput label="Nuevo proveedor" value={newSupplier} onChange={(e) => setNewSupplier(e.currentTarget.value)} />
          <Button variant="default" disabled={newSupplier.trim().length < 2} onClick={() => addSupplier.mutate(newSupplier.trim(), { onSuccess: (s: any) => { setF({ ...f, supplierId: String(s.id) }); setNewSupplier(''); } })}>Agregar</Button>
        </Group>
        <Textarea label="Nota" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} />
        <Group justify="flex-end">
          <Button loading={save.isPending} disabled={!f.variantId || !f.quantity}
            onClick={() => save.mutate({ variantId: f.variantId, quantity: Number(f.quantity), unitCost: f.unitCost === '' ? null : Number(f.unitCost), lotCode: f.lotCode || null, expiresAt: toISODate(f.expiresAt), supplierId: f.supplierId ? Number(f.supplierId) : null, notes: f.notes || null }, { onSuccess: () => setF({ ...blank, variantId: f.variantId }) })}>
            Registrar entrada
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

const ADJ = [
  { value: 'SHRINKAGE', label: 'Merma', help: 'Producto dañado, vencido o perdido. Resta unidades.' },
  { value: 'CUSTOMER_RETURN', label: 'Devolución', help: 'Un cliente devolvió producto en buen estado. Suma unidades. Si viene de un pedido, mejor regístrala en el pedido (Registrar devolución) para que también reste la venta.' },
  { value: 'COUNT_ADJUSTMENT', label: 'Conteo físico', help: 'Corrige la diferencia contra lo contado. Usa negativo para restar.' },
];

function AdjustForm({ initialVariant }: { initialVariant: number | null }) {
  const [variantId, setVariantId] = useState<number | null>(initialVariant);
  const [type, setType] = useState('SHRINKAGE');
  const [lotId, setLotId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<string | number>('');
  const [reason, setReason] = useState('');
  const { data: lots } = useApi<any>(variantId ? `/admin/inventory/lots${qs({ variantId, pageSize: 100 })}` : null);
  const save = useAction((b: any) => api.post('/admin/inventory/adjustments', b), { success: 'Ajuste registrado', invalidate: ['/admin/inventory', '/admin/products', '/admin/dashboard'] });
  const help = ADJ.find((a) => a.value === type)!.help;
  return (
    <Paper withBorder p="md" maw={720}>
      <Stack>
        <SegmentedControl data={ADJ} value={type} onChange={setType} />
        <Alert variant="light">{help}</Alert>
        <VariantSelect value={variantId} onChange={(id) => { setVariantId(id); setLotId(null); }} />
        <Select label="Lote" placeholder="Elige el lote" data={(lots?.items ?? []).map((l: any) => ({ value: String(l.id), label: `${l.lotCode} · vence ${dateOnly(l.expiresAt)} · ${l.quantityOnHand} unid.` }))} value={lotId} onChange={setLotId} />
        <NumberInput label="Cantidad" allowNegative={type === 'COUNT_ADJUSTMENT'} value={quantity} onChange={setQuantity} />
        <Textarea label="Motivo" required placeholder="Ej. envase roto al recibir" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
        <Group justify="flex-end">
          <Button loading={save.isPending} disabled={!lotId || !quantity || reason.trim().length < 3}
            onClick={() => save.mutate({ lotId: Number(lotId), type, quantity: Number(quantity), reason }, { onSuccess: () => { setQuantity(''); setReason(''); } })}>Registrar ajuste</Button>
        </Group>
      </Stack>
    </Paper>
  );
}

function LotsTable() {
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [withStock, setWithStock] = useState('true');
  const [withoutCost, setWithoutCost] = useState(false);
  const [page, setPage] = useState(1);
  const { data } = useApi<any>(`/admin/inventory/lots${qs({ q: debounced, withStock, withoutCost: withoutCost ? 'true' : undefined, page, pageSize: 30 })}`);
  return (
    <Paper withBorder p="md">
      <Group mb="md">
        <TextInput placeholder="Buscar producto, SKU o lote" value={search} onChange={(e) => { setSearch(e.currentTarget.value); setPage(1); }} />
        <SegmentedControl data={[{ value: 'true', label: 'Con existencia' }, { value: 'false', label: 'Todos' }]} value={withStock} onChange={setWithStock} />
        {isAdmin && <SegmentedControl data={[{ value: 'all', label: 'Cualquier costo' }, { value: 'missing', label: 'Sin costo' }]} value={withoutCost ? 'missing' : 'all'} onChange={(v) => { setWithoutCost(v === 'missing'); setPage(1); }} />}
      </Group>
      <ScrollArea>
        <Table miw={760}>
          <Table.Thead><Table.Tr><Table.Th>Producto</Table.Th><Table.Th>SKU</Table.Th><Table.Th>Lote</Table.Th><Table.Th>Vence</Table.Th><Table.Th>Recibido</Table.Th><Table.Th>Existencia</Table.Th>{isAdmin && <Table.Th>Costo unit.</Table.Th>}<Table.Th>Proveedor</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {data?.items.map((l: any) => {
              return (
                <Table.Tr key={l.id}>
                  <Table.Td>{l.variant.product.name} · {l.variant.presentation}</Table.Td>
                  <Table.Td>{l.variant.sku}</Table.Td>
                  <Table.Td>{l.lotCode}</Table.Td>
                  <Table.Td><LotExpiry lot={l} /></Table.Td>
                  <Table.Td>{dateOnly(l.receivedAt)}</Table.Td>
                  <Table.Td>{l.quantityOnHand} / {l.quantityReceived}</Table.Td>
                  {isAdmin && <Table.Td><LotCost lot={l} /></Table.Td>}
                  <Table.Td>{l.supplier?.name ?? '—'}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {data && data.total > data.pageSize && <Group justify="center" mt="md"><Pagination total={Math.ceil(data.total / data.pageSize)} value={page} onChange={setPage} /></Group>}
    </Paper>
  );
}

function MovementsTable() {
  const [type, setType] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const { data } = useApi<any>(`/admin/inventory/movements${qs({ type, q: debounced, page, pageSize: 30 })}`);
  return (
    <Paper withBorder p="md">
      <Group mb="md">
        <TextInput placeholder="Buscar producto o SKU" value={search} onChange={(e) => { setSearch(e.currentTarget.value); setPage(1); }} />
        <Select placeholder="Tipo" clearable data={Object.entries(MOVEMENT).map(([value, m]) => ({ value, label: m.label }))} value={type} onChange={(v) => { setType(v); setPage(1); }} />
      </Group>
      <ScrollArea>
        <Table miw={760}>
          <Table.Thead><Table.Tr><Table.Th>Fecha</Table.Th><Table.Th>Tipo</Table.Th><Table.Th>Producto</Table.Th><Table.Th>Lote</Table.Th><Table.Th>Cantidad</Table.Th><Table.Th>Motivo</Table.Th><Table.Th>Usuario</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {data?.items.map((m: any) => (
              <Table.Tr key={m.id}>
                <Table.Td>{dateTime(m.createdAt)}</Table.Td>
                <Table.Td><Badge variant="light" color={MOVEMENT[m.type].color}>{MOVEMENT[m.type].label}</Badge></Table.Td>
                <Table.Td>{m.variant.product.name} · {m.variant.presentation}</Table.Td>
                <Table.Td>{m.lot.lotCode}</Table.Td>
                <Table.Td><Text c={m.quantity < 0 ? 'red' : 'green'} fw={600}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Text></Table.Td>
                <Table.Td><Text size="sm">{m.order ? `Pedido ${m.order.number}` : m.reason ?? '—'}</Text></Table.Td>
                <Table.Td>{m.user.name}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {data && data.total > data.pageSize && <Group justify="center" mt="md"><Pagination total={Math.ceil(data.total / data.pageSize)} value={page} onChange={setPage} /></Group>}
    </Paper>
  );
}

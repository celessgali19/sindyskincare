import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ActionIcon, Badge, Button, Group, Modal, NumberInput, Pagination, Paper, SegmentedControl, SimpleGrid, Stack, Table, Text, TextInput, Textarea, ScrollArea, Switch } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { api, qs } from '../lib/api';
import { fail, ok, useApi } from '../lib/hooks';
import { PageHeader } from '../components/ui';
import { VariantSelect } from '../components/VariantSelect';
import { dateTime, ORDER_STATUS, q } from '../lib/format';

export default function OrdersPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const { data } = useApi<any>(`/admin/orders${qs({ status, q: debounced, page })}`);
  const counts = data?.counts ?? {};
  return (
    <>
      <PageHeader title="Pedidos" description="Confirma transferencias y despacha. El inventario se descuenta al despachar." actions={<Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Pedido manual</Button>} />
      <Paper withBorder p="md">
        <ScrollArea mb="md">
          <SegmentedControl value={status} onChange={(v) => { setParams(v ? { status: v } : {}); setPage(1); }}
            data={[{ value: '', label: 'Todos' }, ...Object.entries(ORDER_STATUS).map(([value, s]) => ({ value, label: `${s.label}${counts[value] ? ` (${counts[value]})` : ''}` }))]} />
        </ScrollArea>
        <TextInput mb="md" placeholder="Buscar por número, cliente, correo o teléfono" value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
        <ScrollArea>
          <Table highlightOnHover miw={720}>
            <Table.Thead><Table.Tr><Table.Th>Pedido</Table.Th><Table.Th>Fecha</Table.Th><Table.Th>Cliente</Table.Th><Table.Th>Total</Table.Th><Table.Th>Estado</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data?.items.map((o: any) => (
                <Table.Tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/pedidos/${o.id}`)}>
                  <Table.Td fw={600}>{o.number}</Table.Td>
                  <Table.Td>{dateTime(o.createdAt)}</Table.Td>
                  <Table.Td><Text size="sm">{o.customerName}</Text><Text size="xs" c="dimmed">{o.customerPhone}</Text></Table.Td>
                  <Table.Td>{q(o.total)}</Table.Td>
                  <Table.Td><Badge color={ORDER_STATUS[o.status].color}>{ORDER_STATUS[o.status].label}</Badge></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
        {data && !data.items.length && <Text c="dimmed" ta="center" py="md">Sin pedidos</Text>}
        {data && data.total > data.pageSize && <Group justify="center" mt="md"><Pagination total={Math.ceil(data.total / data.pageSize)} value={page} onChange={setPage} /></Group>}
      </Paper>
      <ManualOrder opened={creating} onClose={() => setCreating(false)} onCreated={(id) => nav(`/pedidos/${id}`)} />
    </>
  );
}

function ManualOrder({ opened, onClose, onCreated }: { opened: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const [c, setC] = useState({ customerName: '', customerEmail: '', customerPhone: '', shippingAddress: '', shippingCity: '', shippingDept: 'Guatemala', notes: '', couponCode: '' });
  const [pickup, setPickup] = useState(false);
  const [items, setItems] = useState<{ variantId: number | null; quantity: number }[]>([{ variantId: null, quantity: 1 }]);
  const [busy, setBusy] = useState(false);
  const f = (k: keyof typeof c) => ({ value: c[k], onChange: (e: any) => setC({ ...c, [k]: e.currentTarget.value }) });
  return (
    <Modal opened={opened} onClose={onClose} title="Pedido manual (WhatsApp, teléfono, tienda física)" size="lg">
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Nombre" required {...f('customerName')} />
          <TextInput label="Teléfono" required {...f('customerPhone')} />
          <TextInput label="Correo (opcional)" type="email" {...f('customerEmail')} />
          <TextInput label="Cupón" {...f('couponCode')} />
        </SimpleGrid>
        <Switch label="Recoge en tienda (sin costo de envío)" checked={pickup} onChange={(e) => setPickup(e.currentTarget.checked)} />
        {!pickup && (
          <>
            <TextInput label="Dirección" required {...f('shippingAddress')} />
            <SimpleGrid cols={2}>
              <TextInput label="Municipio" required {...f('shippingCity')} />
              <TextInput label="Departamento" required {...f('shippingDept')} />
            </SimpleGrid>
          </>
        )}
        {items.map((it, i) => (
          <Group key={i} align="flex-end" wrap="nowrap">
            <div style={{ flex: 1 }}><VariantSelect value={it.variantId} onChange={(id) => setItems((x) => x.map((y, j) => (j === i ? { ...y, variantId: id } : y)))} /></div>
            <NumberInput label="Cant." min={1} w={80} value={it.quantity} onChange={(v) => setItems((x) => x.map((y, j) => (j === i ? { ...y, quantity: Number(v) || 1 } : y)))} />
            <ActionIcon mb={6} color="red" variant="subtle" disabled={items.length === 1} onClick={() => setItems((x) => x.filter((_, j) => j !== i))}><IconTrash size={16} /></ActionIcon>
          </Group>
        ))}
        <Button variant="default" size="xs" w="fit-content" leftSection={<IconPlus size={14} />} onClick={() => setItems((x) => [...x, { variantId: null, quantity: 1 }])}>Agregar producto</Button>
        <Textarea label="Notas" {...f('notes')} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true);
            try {
              const o = await api.post<any>('/admin/orders', { ...c, pickup, customerEmail: c.customerEmail || undefined, couponCode: c.couponCode || null, notes: c.notes || null, items: items.filter((x) => x.variantId) });
              ok(`Pedido ${o.number} creado`);
              onCreated(o.id);
            } catch (e) { fail(e); } finally { setBusy(false); }
          }}>Crear pedido</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

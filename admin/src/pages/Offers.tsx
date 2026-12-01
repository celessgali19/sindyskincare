import { useState } from 'react';
import { ActionIcon, Badge, Button, Group, Modal, NumberInput, Paper, SegmentedControl, Select, Stack, Switch, Table, Text, ScrollArea } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { api } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { PageHeader } from '../components/ui';
import { VariantSelect } from '../components/VariantSelect';
import { dateTime, endOfDay, q } from '../lib/format';

/** Formulario de oferta: precio fijo o porcentaje, con fechas opcionales. */
export function OfferForm({ opened, onClose, variants }: { opened: boolean; onClose: () => void; variants?: { value: string; label: string }[] }) {
  const [f, setF] = useState<any>({ type: 'PERCENT', value: '', variantId: null, startsAt: null, endsAt: null, active: true });
  const save = useAction((b: any) => api.post('/admin/offers', b), { success: 'Oferta creada', invalidate: ['/admin/offers', '/admin/products'] });
  return (
    <Modal opened={opened} onClose={onClose} title="Nueva oferta">
      <Stack>
        {variants ? (
          <Select label="Presentación" data={variants} value={f.variantId ? String(f.variantId) : null} onChange={(v) => setF({ ...f, variantId: v ? Number(v) : null })} />
        ) : (
          <VariantSelect value={f.variantId} onChange={(id) => setF({ ...f, variantId: id })} />
        )}
        <SegmentedControl data={[{ value: 'PERCENT', label: 'Porcentaje' }, { value: 'FIXED_PRICE', label: 'Precio de oferta' }]} value={f.type} onChange={(v) => setF({ ...f, type: v })} />
        <NumberInput label={f.type === 'PERCENT' ? 'Descuento (%)' : 'Precio de oferta (Q)'} min={0} max={f.type === 'PERCENT' ? 99 : undefined} decimalScale={2} value={f.value} onChange={(v) => setF({ ...f, value: v })} />
        <DateTimePicker label="Desde (opcional)" clearable valueFormat="DD/MM/YYYY HH:mm" value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} />
        <DateTimePicker label="Hasta (opcional)" clearable valueFormat="DD/MM/YYYY HH:mm" value={f.endsAt} onChange={(v) => setF({ ...f, endsAt: endOfDay(v) })} />
        <Switch label="Activa" checked={f.active} onChange={(e) => setF({ ...f, active: e.currentTarget.checked })} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => save.mutate({ ...f, value: Number(f.value), startsAt: f.startsAt?.toISOString() ?? null, endsAt: f.endsAt?.toISOString() ?? null }, { onSuccess: onClose })}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function OffersPage() {
  const { data = [] } = useApi<any[]>('/admin/offers');
  const [open, setOpen] = useState(false);
  const toggle = useAction(({ id, active }: { id: number; active: boolean }) => api.patch(`/admin/offers/${id}`, { active }), { invalidate: ['/admin/offers', '/admin/products'] });
  const del = useAction((id: number) => api.del(`/admin/offers/${id}`), { success: 'Oferta eliminada', invalidate: ['/admin/offers', '/admin/products'] });
  return (
    <>
      <PageHeader title="Ofertas" description="La etiqueta “Oferta” y el precio tachado aparecen solos en la tienda mientras la oferta esté vigente." actions={<Button leftSection={<IconPlus size={16} />} onClick={() => setOpen(true)}>Nueva oferta</Button>} />
      <Paper withBorder p="md">
        <ScrollArea>
          <Table miw={700}>
            <Table.Thead><Table.Tr><Table.Th>Producto</Table.Th><Table.Th>Precio normal</Table.Th><Table.Th>Oferta</Table.Th><Table.Th>Vigencia</Table.Th><Table.Th>Estado</Table.Th><Table.Th>Activa</Table.Th><Table.Th /></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data.map((o) => (
                <Table.Tr key={o.id}>
                  <Table.Td>{o.variant.product.name} · {o.variant.presentation}</Table.Td>
                  <Table.Td>{q(o.variant.price)}</Table.Td>
                  <Table.Td>{o.type === 'PERCENT' ? `${Number(o.value)}%` : q(o.value)}</Table.Td>
                  <Table.Td><Text size="xs">{dateTime(o.startsAt)} → {dateTime(o.endsAt)}</Text></Table.Td>
                  <Table.Td>{o.current ? <Badge color="green">Vigente</Badge> : <Badge color="gray">No vigente</Badge>}</Table.Td>
                  <Table.Td><Switch checked={o.active} onChange={(e) => toggle.mutate({ id: o.id, active: e.currentTarget.checked })} /></Table.Td>
                  <Table.Td><ActionIcon color="red" variant="subtle" onClick={() => del.mutate(o.id)}><IconTrash size={16} /></ActionIcon></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
        {!data.length && <Text c="dimmed" ta="center" py="md">Sin ofertas</Text>}
      </Paper>
      <OfferForm opened={open} onClose={() => setOpen(false)} />
    </>
  );
}

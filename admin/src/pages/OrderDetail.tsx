import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Grid, Group, Modal, NumberInput, Paper, Select, Stack, Switch, Table, Text, Textarea, Title, Anchor, ScrollArea } from '@mantine/core';
import { modals } from '@mantine/modals';
import { api } from '../lib/api';
import { fail, ok, useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { PageHeader } from '../components/ui';
import { dateOnly, dateTime, ORDER_STATUS, q } from '../lib/format';

export default function OrderDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { isAdmin } = useAuth();
  const { data: o, refetch } = useApi<any>(`/admin/orders/${id}`);
  const [dispatching, setDispatching] = useState(false);
  const [picks, setPicks] = useState<Record<number, string | null>>({});
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [retOpen, setRetOpen] = useState(false);
  const [retQty, setRetQty] = useState<Record<number, number>>({});
  const [retRestock, setRetRestock] = useState(true);
  const [retReason, setRetReason] = useState('');
  const [returning, setReturning] = useState(false);
  if (!o) return null;

  const returnedOf = (itemId: number) => (o.returns ?? []).filter((r: any) => r.orderItemId === itemId).reduce((s: number, r: any) => s + r.quantity, 0);
  const retTotal = Object.values(retQty).reduce((s, n) => s + (n || 0), 0);
  const saveReturn = () => {
    const items = Object.entries(retQty).filter(([, n]) => n > 0).map(([k, n]) => ({ orderItemId: Number(k), quantity: n }));
    setReturning(true);
    api.post(`/admin/orders/${id}/returns`, { items, restock: retRestock, reason: retReason })
      .then(() => {
        ok(retRestock ? 'Devolución registrada; el producto regresó al inventario' : 'Devolución registrada');
        setRetOpen(false); setRetQty({}); setRetReason(''); setRetRestock(true);
        refetch();
      })
      .catch(fail)
      .finally(() => setReturning(false));
  };

  const act = (path: string, body: unknown, msg: string) => api.post(`/admin/orders/${id}/${path}`, body).then(() => { ok(msg); refetch(); }).catch(fail);
  const st = ORDER_STATUS[o.status];
  const dispatch = () => {
    const allocations = o.items.flatMap((it: any) => (picks[it.id] ? [{ orderItemId: it.id, lotId: Number(picks[it.id]), quantity: it.quantity }] : []));
    setDispatching(true);
    act('dispatch', { allocations }, 'Pedido despachado; inventario descontado').finally(() => setDispatching(false));
  };

  return (
    <>
      <PageHeader title={`Pedido ${o.number}`} description={`Creado ${dateTime(o.createdAt)}`} actions={<><Badge size="lg" color={st.color}>{st.label}</Badge><Button variant="default" onClick={() => nav('/pedidos')}>Volver</Button></>} />
      <Grid>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Paper withBorder p="md" mb="md">
            <Title order={5} mb="sm">Productos</Title>
            <ScrollArea>
              <Table miw={600}>
                <Table.Thead><Table.Tr><Table.Th>Producto</Table.Th><Table.Th>Cant.</Table.Th><Table.Th>Precio</Table.Th><Table.Th>Total</Table.Th><Table.Th>{o.status === 'PAID' ? 'Lote a despachar' : 'Lotes'}</Table.Th></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {o.items.map((it: any) => (
                    <Table.Tr key={it.id}>
                      <Table.Td><Text size="sm">{it.productName} · {it.presentation}</Text><Text size="xs" c="dimmed">{it.sku}{it.variant.kitComponents.length ? ' · Kit' : ''}</Text></Table.Td>
                      <Table.Td>{it.quantity}{returnedOf(it.id) > 0 && <Text size="xs" c="red">−{returnedOf(it.id)} devuelto</Text>}</Table.Td>
                      <Table.Td>{q(it.unitPrice)}</Table.Td>
                      <Table.Td>{q(it.lineTotal)}</Table.Td>
                      <Table.Td>
                        {o.status === 'PAID' ? (
                          it.variant.kitComponents.length ? <Text size="xs" c="dimmed">Automático por componente</Text> : (
                            <Select size="xs" placeholder="Automático (vence antes)" clearable value={picks[it.id] ?? null} onChange={(v) => setPicks({ ...picks, [it.id]: v })}
                              data={(o.lotOptions[it.id] ?? []).map((l: any) => ({ value: String(l.id), label: `${l.lotCode} · vence ${dateOnly(l.expiresAt)} · ${l.quantityOnHand} unid.` }))} />
                          )
                        ) : (
                          <Stack gap={0}>{it.lots.map((l: any) => <Text key={l.id} size="xs">{l.lot.lotCode} × {l.quantity}{isAdmin && l.unitCost ? ` · costo ${q(l.unitCost)}` : ''}</Text>)}</Stack>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
            <Stack gap={2} align="flex-end" mt="sm">
              <Text size="sm">Subtotal: {q(o.subtotal)}</Text>
              {Number(o.discountTotal) > 0 && <Text size="sm">Descuento{o.couponCode ? ` (${o.couponCode})` : ''}: −{q(o.discountTotal)}</Text>}
              <Text size="sm">Envío: {Number(o.shippingTotal) ? q(o.shippingTotal) : 'Gratis'}</Text>
              <Text fw={700}>Total: {q(o.total)}</Text>
            </Stack>
          </Paper>

          {(o.returns ?? []).length > 0 && (
            <Paper withBorder p="md" mb="md">
              <Title order={5} mb="sm">Devoluciones</Title>
              <Stack gap="xs">
                {o.returns.map((r: any) => {
                  const it = o.items.find((x: any) => x.id === r.orderItemId);
                  return (
                    <Stack key={r.id} gap={0}>
                      <Text size="sm">{r.quantity} × {it?.productName} · {it?.presentation} · {q(r.amount)} {r.restock ? <Badge size="xs" color="green" variant="light">Regresó al inventario</Badge> : <Badge size="xs" color="gray" variant="light">No regresó al inventario</Badge>}</Text>
                      <Text size="xs" c="dimmed">{dateTime(r.createdAt)} · {r.user?.name} · {r.reason}</Text>
                    </Stack>
                  );
                })}
              </Stack>
            </Paper>
          )}

          <Paper withBorder p="md">
            <Title order={5} mb="sm">Reportes de transferencia</Title>
            {o.payments.map((p: any) => (
              <Paper key={p.id} withBorder p="sm" mb="xs">
                <Group justify="space-between">
                  <Stack gap={0}>
                    <Text size="sm" fw={500}>{p.bank} · Ref. {p.reference} · {q(p.amount)}</Text>
                    <Text size="xs" c="dimmed">Pagado {dateTime(p.paidAt)} · reportado {dateTime(p.createdAt)}</Text>
                    {p.receiptUrl && <Anchor size="xs" href={p.receiptUrl} target="_blank" rel="noopener noreferrer">Ver comprobante</Anchor>}
                    {p.reviewedBy && <Text size="xs" c="dimmed">Revisado por {p.reviewedBy.name}{p.reviewNote ? `: ${p.reviewNote}` : ''}</Text>}
                  </Stack>
                  {p.status === 'PENDING' ? (
                    <Group gap="xs">
                      <Button size="xs" color="green" onClick={() => act(`payments/${p.id}/review`, { approve: true }, 'Pago aprobado')}>Aprobar</Button>
                      <Button size="xs" color="red" variant="light" onClick={() => act(`payments/${p.id}/review`, { approve: false }, 'Pago rechazado')}>Rechazar</Button>
                    </Group>
                  ) : <Badge color={p.status === 'APPROVED' ? 'green' : 'red'}>{p.status === 'APPROVED' ? 'Aprobado' : 'Rechazado'}</Badge>}
                </Group>
              </Paper>
            ))}
            {!o.payments.length && <Text size="sm" c="dimmed">El cliente aún no ha reportado su pago.</Text>}
          </Paper>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Paper withBorder p="md" mb="md">
            <Title order={5} mb="sm">Acciones</Title>
            <Stack>
              {['PENDING_PAYMENT', 'PAYMENT_REPORTED'].includes(o.status) && (
                <Button onClick={() => modals.openConfirmModal({ title: '¿Confirmar pago?', children: <Text size="sm">Úsalo si ya verificaste la transferencia en el banco.</Text>, onConfirm: () => act('mark-paid', {}, 'Pago confirmado') })}>Confirmar pago</Button>
              )}
              {o.status === 'PAID' && (
                <>
                  <Alert variant="light">Elige el lote de cada producto o déjalo en automático para usar el que vence antes.</Alert>
                  <Button loading={dispatching} onClick={dispatch}>Despachar y descontar inventario</Button>
                </>
              )}
              {o.status === 'DISPATCHED' && <Button color="green" onClick={() => act('deliver', {}, 'Marcado como entregado')}>Marcar como entregado</Button>}
              {['PENDING_PAYMENT', 'PAYMENT_REPORTED', 'PAID'].includes(o.status) && <Button color="red" variant="light" onClick={() => setCancelOpen(true)}>Cancelar pedido</Button>}
              {['DISPATCHED', 'DELIVERED'].includes(o.status) && o.items.some((it: any) => it.quantity > returnedOf(it.id)) && (
                <Button variant="light" color="orange" onClick={() => setRetOpen(true)}>Registrar devolución</Button>
              )}
            </Stack>
          </Paper>
          <Paper withBorder p="md">
            <Title order={5} mb="sm">Cliente y envío</Title>
            <Stack gap={4}>
              <Text size="sm" fw={500}>{o.customerName}</Text>
              <Text size="sm">{o.customerPhone}</Text>
              <Text size="sm">{o.customerEmail}</Text>
              <Text size="sm">{o.shippingAddress}, {o.shippingCity}, {o.shippingDept}</Text>
              {o.notes && <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-line' }}>{o.notes}</Text>}
              {o.dispatchedAt && <Text size="xs" c="dimmed">Despachado {dateTime(o.dispatchedAt)}</Text>}
            </Stack>
          </Paper>
        </Grid.Col>
      </Grid>
      <Modal opened={retOpen} onClose={() => setRetOpen(false)} title="Registrar devolución" size="lg">
        <Stack>
          <Text size="sm" c="dimmed">Indica cuántas unidades devuelve el cliente. La devolución resta la venta en los reportes.</Text>
          {o.items.map((it: any) => {
            const left = it.quantity - returnedOf(it.id);
            return (
              <Group key={it.id} justify="space-between" wrap="nowrap">
                <Stack gap={0}><Text size="sm">{it.productName} · {it.presentation}</Text><Text size="xs" c="dimmed">Vendidas {it.quantity}{left < it.quantity ? `, ya devueltas ${it.quantity - left}` : ''}</Text></Stack>
                <NumberInput w={110} min={0} max={left} disabled={left === 0} allowDecimal={false} value={retQty[it.id] ?? 0} onChange={(v) => setRetQty({ ...retQty, [it.id]: Math.min(left, Math.max(0, Number(v) || 0)) })} aria-label={`Unidades devueltas de ${it.productName}`} />
              </Group>
            );
          })}
          <Switch checked={retRestock} onChange={(e) => setRetRestock(e.currentTarget.checked)} label="El producto está en buen estado y regresa al inventario" description="Apágalo si llegó dañado o abierto: se registra la devolución pero no se suma al stock." />
          <Textarea label="Motivo" required value={retReason} onChange={(e) => setRetReason(e.currentTarget.value)} />
          <Button color="orange" loading={returning} disabled={retTotal === 0 || retReason.trim().length < 3} onClick={saveReturn}>Registrar devolución</Button>
        </Stack>
      </Modal>
      <Modal opened={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancelar pedido">
        <Stack>
          <Textarea label="Motivo" required value={cancelReason} onChange={(e) => setCancelReason(e.currentTarget.value)} />
          <Button color="red" disabled={cancelReason.trim().length < 3} onClick={() => act('cancel', { reason: cancelReason }, 'Pedido cancelado').then(() => setCancelOpen(false))}>Cancelar pedido</Button>
        </Stack>
      </Modal>
    </>
  );
}

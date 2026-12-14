import { useState } from 'react';
import { Alert, SimpleGrid, Paper, Text, Group, Table, Badge, Title, Stack, Anchor, ScrollArea, Pagination } from '@mantine/core';
import { Link } from 'react-router-dom';

const LOW_PAGE_SIZE = 5;
import { PageHeader } from '../components/ui';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { dateOnly, q } from '../lib/format';

function Stat({ label, value, color, to }: { label: string; value: string | number; color?: string; to?: string }) {
  const inner = (
    <Paper withBorder p="md">
      <Text size="sm" c="dimmed">{label}</Text>
      <Text fz={28} fw={700} c={color}>{value}</Text>
    </Paper>
  );
  return to ? <Anchor component={Link} to={to} underline="never" c="inherit">{inner}</Anchor> : inner;
}

export default function DashboardPage() {
  const { isAdmin } = useAuth();
  const { data: d } = useApi<any>('/admin/dashboard');
  const { data: alerts } = useApi<any>('/admin/inventory/alerts');
  // Stock bajo: 5 por página. Si la lista se acorta, no quedarse en una página vacía.
  const [lowPage, setLowPage] = useState(1);
  const lowStock: any[] = alerts?.lowStock ?? [];
  const lowPages = Math.ceil(lowStock.length / LOW_PAGE_SIZE);
  const lowPageSafe = Math.min(lowPage, Math.max(1, lowPages));
  return (
    <>
      <PageHeader title="Tablero" description="Resumen y alertas de inventario" />
      {d?.warnings?.map((w: any) => (
        <Alert key={w.code} color="red" variant="light" title="Falta configurar la tienda" mb="md">
          {w.message}{isAdmin && <> <Anchor component={Link} to={w.to} size="sm">Ir a Configuración</Anchor></>}
        </Alert>
      ))}
      <SimpleGrid cols={{ base: 2, md: isAdmin ? 4 : 3, lg: isAdmin ? 7 : 6 }} mb="lg">
        <Stat label="Pagos por revisar" value={d?.pendingPayments ?? '—'} color={d?.pendingPayments ? 'yellow.9' : undefined} to="/pedidos?status=PAYMENT_REPORTED" />
        <Stat label="Por despachar" value={d?.toDispatch ?? '—'} color={d?.toDispatch ? 'blue.8' : undefined} to="/pedidos?status=PAID" />
        <Stat label={`Vencen en ${d?.expiryAlertDays ?? 60} días`} value={d?.expiring ?? '—'} color={d?.expiring ? 'orange.8' : undefined} />
        <Stat label="Lotes vencidos" value={d?.expired ?? '—'} color={d?.expired ? 'red.8' : undefined} />
        <Stat label="Stock bajo" value={d?.lowStock ?? '—'} color={d?.lowStock ? 'red.8' : undefined} />
        <Stat label="Productos visibles" value={d?.products ?? '—'} to="/productos" />
        {isAdmin && <Stat label="Ventas del mes" value={q(d?.monthSales)} to="/reportes" />}
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <AlertTable title="Vencidos con existencia" color="red" rows={alerts?.expired} />
        <AlertTable title={`Por vencer (próximos ${alerts?.expiryAlertDays ?? 60} días)`} color="orange" rows={alerts?.expiring} />
        <Paper withBorder p="md">
          <Title order={5} mb="sm">Stock bajo</Title>
          <ScrollArea>
            <Table miw={400}>
              <Table.Thead><Table.Tr><Table.Th>Producto</Table.Th><Table.Th>SKU</Table.Th><Table.Th>Existencia</Table.Th><Table.Th>Mínimo</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {lowStock.slice((lowPageSafe - 1) * LOW_PAGE_SIZE, lowPageSafe * LOW_PAGE_SIZE).map((v: any) => (
                  <Table.Tr key={v.id}>
                    <Table.Td><Anchor component={Link} to={`/productos/${v.product.id}`}>{v.product.name} · {v.presentation}</Anchor></Table.Td>
                    <Table.Td>{v.sku}</Table.Td>
                    <Table.Td><Badge color={v.stock === 0 ? 'red' : 'orange'}>{v.stock}</Badge></Table.Td>
                    <Table.Td>{v.threshold}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
          {!lowStock.length && <Text c="dimmed" size="sm">Todo en orden</Text>}
          {lowPages > 1 && <Group justify="center" mt="sm"><Pagination size="sm" total={lowPages} value={lowPageSafe} onChange={setLowPage} /></Group>}
        </Paper>
      </SimpleGrid>
    </>
  );
}

function AlertTable({ title, color, rows }: { title: string; color: string; rows?: any[] }) {
  return (
    <Paper withBorder p="md">
      <Title order={5} mb="sm">{title}</Title>
      {rows?.length ? (
        <ScrollArea>
          <Table miw={420}>
            <Table.Thead><Table.Tr><Table.Th>Producto</Table.Th><Table.Th>Lote</Table.Th><Table.Th>Vence</Table.Th><Table.Th>Unid.</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {rows.map((l) => (
                <Table.Tr key={l.id}>
                  <Table.Td>{l.variant.product.name} · {l.variant.presentation}</Table.Td>
                  <Table.Td>{l.lotCode}</Table.Td>
                  <Table.Td><Stack gap={0}><span>{dateOnly(l.expiresAt)}</span><Badge size="xs" color={color}>{l.daysLeft < 0 ? `hace ${-l.daysLeft} días` : `en ${l.daysLeft} días`}</Badge></Stack></Table.Td>
                  <Table.Td>{l.quantityOnHand}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      ) : (
        <Group><Text c="dimmed" size="sm">Nada pendiente</Text></Group>
      )}
    </Paper>
  );
}

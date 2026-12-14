import { useState } from 'react';
import { Alert, Badge, Button, Card, FileButton, Group, Paper, SegmentedControl, SimpleGrid, Stack, Table, Text, Title, ScrollArea, List } from '@mantine/core';
import { IconDownload, IconFileUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { api, download } from '../lib/api';
import { fail, ok, useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { PageHeader } from '../components/ui';
import { dateTime, q } from '../lib/format';

export default function ImportPage() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const [kind, setKind] = useState<'products' | 'stock'>(isAdmin ? 'products' : 'stock');
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const { data: history = [], refetch } = useApi<any[]>('/admin/imports');
  const noCost = preview ? preview.rows.filter((r: any) => r.ok && r.warnings?.length).length : 0;

  const upload = async (file: File | null) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    setBusy(true);
    try {
      setPreview(await api.post(`/admin/imports/${kind}/preview`, fd));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const commit = async (includePartial: boolean) => {
    setBusy(true);
    try {
      const r = await api.post<{ applied: number }>(`/admin/imports/${preview.batchId}/commit`, { includePartial });
      ok(`Se aplicaron ${r.applied} filas`);
      setPreview(null);
      refetch();
      qc.invalidateQueries();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Carga desde Excel" description="Sube muchos productos o entradas de inventario a la vez. Primero verás una vista previa; nada cambia hasta que confirmes." />
      {isAdmin && <SegmentedControl mb="md" value={kind} onChange={(v) => { setKind(v as any); setPreview(null); }} data={[{ value: 'products', label: 'Productos (catálogo + inventario)' }, { value: 'stock', label: 'Entradas de inventario' }]} />}
      <SimpleGrid cols={{ base: 1, md: 2 }} mb="md">
        <Card withBorder>
          <Title order={5} mb="xs">1. Descarga la plantilla</Title>
          {kind === 'products' ? (
            <List size="sm" spacing={4} mb="sm">
              <List.Item>Una fila por presentación (SKU). Si dejas el SKU vacío se genera solo.</List.Item>
              <List.Item>Marca y Categoría deben existir en el panel; la plantilla trae listas desplegables con las actuales.</List.Item>
              <List.Item>Si el SKU ya existe se actualizan nombre, precio y descripción, y la cantidad entra como lote nuevo.</List.Item>
              <List.Item>El costo es opcional: si no lo sabes déjalo vacío y regístralo después en Inventario &gt; Lotes.</List.Item>
            </List>
          ) : (
            <List size="sm" spacing={4} mb="sm">
              <List.Item>Solo suma inventario a SKU que ya existen. No cambia precios ni textos.</List.Item>
              <List.Item>Cada fila crea un lote con su costo y vencimiento (el costo es opcional). El proveedor se crea si no existe.</List.Item>
            </List>
          )}
          <Button variant="light" leftSection={<IconDownload size={16} />} onClick={() => download(`/admin/imports/templates/${kind}`)}>Descargar plantilla</Button>
        </Card>
        <Card withBorder>
          <Title order={5} mb="xs">2. Sube el archivo lleno</Title>
          <Text size="sm" c="dimmed" mb="sm">Formato .xlsx, máximo 5,000 filas. Fechas como AAAA-MM-DD o DD/MM/AAAA.</Text>
          <FileButton accept=".xlsx" onChange={upload}>
            {(p) => <Button {...p} loading={busy} leftSection={<IconFileUpload size={16} />}>Elegir archivo</Button>}
          </FileButton>
        </Card>
      </SimpleGrid>

      {preview && (
        <Paper withBorder p="md" mb="md">
          <Group justify="space-between" mb="sm">
            <Group>
              <Title order={5}>3. Revisa y confirma</Title>
              <Badge color="green">{preview.ok} correctas</Badge>
              {preview.withErrors > 0 && <Badge color="red">{preview.withErrors} con errores</Badge>}
              {noCost > 0 && <Badge color="orange">{noCost} sin costo</Badge>}
            </Group>
            <Group>
              <Button variant="default" onClick={() => setPreview(null)}>Descartar</Button>
              {preview.withErrors > 0 && preview.ok > 0 && <Button variant="light" color="orange" loading={busy} onClick={() => commit(true)}>Cargar solo las {preview.ok} correctas</Button>}
              {preview.withErrors === 0 && <Button loading={busy} onClick={() => commit(false)}>Confirmar carga</Button>}
            </Group>
          </Group>
          {preview.withErrors > 0 && <Alert color="red" mb="sm">Corrige las filas marcadas en tu Excel y vuelve a subirlo, o carga solo las correctas.</Alert>}
          <ScrollArea h={460}>
            <Table stickyHeader miw={800} fz="sm">
              <Table.Thead>
                <Table.Tr><Table.Th>Fila</Table.Th><Table.Th>SKU</Table.Th><Table.Th>{kind === 'products' ? 'Producto' : 'Producto'}</Table.Th>{kind === 'products' && <Table.Th>Precio</Table.Th>}<Table.Th>Cant.</Table.Th><Table.Th>Vence</Table.Th><Table.Th>Acción</Table.Th><Table.Th>Errores y avisos</Table.Th></Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {preview.rows.map((r: any) => (
                  <Table.Tr key={r.row} bg={r.ok ? undefined : 'red.0'}>
                    <Table.Td>{r.row}</Table.Td>
                    <Table.Td>{r.data.sku}</Table.Td>
                    <Table.Td>{kind === 'products' ? `${r.data.name} · ${r.data.presentation}` : r.data.product ?? '—'}</Table.Td>
                    {kind === 'products' && <Table.Td>{q(r.data.price)}</Table.Td>}
                    <Table.Td>{r.data.quantity}</Table.Td>
                    <Table.Td>{r.data.expiresAt ?? '—'}</Table.Td>
                    <Table.Td><Badge variant="light" color={r.ok ? 'brand' : 'gray'}>{r.action}</Badge></Table.Td>
                    <Table.Td><Stack gap={0}>{r.errors.map((e: string) => <Text key={e} size="xs" c="red">{e}</Text>)}{(r.warnings ?? []).map((w: string) => <Text key={w} size="xs" c="orange">{w}</Text>)}</Stack></Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Title order={5} mb="sm">Cargas recientes</Title>
        <ScrollArea>
          <Table miw={600}>
            <Table.Thead><Table.Tr><Table.Th>Fecha</Table.Th><Table.Th>Tipo</Table.Th><Table.Th>Archivo</Table.Th><Table.Th>Filas</Table.Th><Table.Th>Estado</Table.Th><Table.Th>Usuario</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {history.map((h) => (
                <Table.Tr key={h.id}>
                  <Table.Td>{dateTime(h.createdAt)}</Table.Td>
                  <Table.Td>{h.type === 'PRODUCTS' ? 'Productos' : 'Entradas'}</Table.Td>
                  <Table.Td>{h.fileName}</Table.Td>
                  <Table.Td>{h.rowsOk} / {h.rowsTotal}</Table.Td>
                  <Table.Td><Badge color={h.status === 'COMPLETED' ? 'green' : h.status === 'FAILED' ? 'red' : 'gray'}>{h.status === 'COMPLETED' ? 'Aplicada' : h.status === 'FAILED' ? 'Falló' : 'Sin confirmar'}</Badge></Table.Td>
                  <Table.Td>{h.user.name}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      </Paper>
    </>
  );
}

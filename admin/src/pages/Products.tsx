import { useState } from 'react';
import { Badge, Button, Group, Image, Pagination, Paper, Select, Stack, Table, Text, TextInput, ScrollArea } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconDownload, IconPlus, IconSearch } from '@tabler/icons-react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader, YesNo } from '../components/ui';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { download, qs } from '../lib/api';
import { q } from '../lib/format';

export default function ProductsPage() {
  const nav = useNavigate();
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [brandId, setBrandId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const { data: brands = [] } = useApi<any[]>('/admin/brands');
  const { data: cats = [] } = useApi<any[]>('/admin/categories');
  const { data } = useApi<any>(`/admin/products${qs({ q: debounced, brandId, categoryId, page })}`);

  return (
    <>
      <PageHeader title="Productos" description="Catálogo, presentaciones, precios y existencias" actions={isAdmin && (
        <Group gap="xs">
          <Button variant="light" leftSection={<IconDownload size={16} />} onClick={() => download(`/admin/products/export${qs({ q: debounced, brandId, categoryId })}`)}>Descargar Excel</Button>
          <Button leftSection={<IconPlus size={16} />} onClick={() => nav('/productos/nuevo')}>Nuevo producto</Button>
        </Group>
      )} />
      <Paper withBorder p="md">
        <Group mb="md" grow preventGrowOverflow={false} wrap="wrap">
          <TextInput leftSection={<IconSearch size={16} />} placeholder="Nombre, SKU o código de barras" value={search} onChange={(e) => { setSearch(e.currentTarget.value); setPage(1); }} miw={220} />
          <Select placeholder="Marca" clearable data={brands.map((b) => ({ value: String(b.id), label: b.name }))} value={brandId} onChange={(v) => { setBrandId(v); setPage(1); }} />
          <Select placeholder="Categoría" clearable data={cats.map((c) => ({ value: String(c.id), label: c.name }))} value={categoryId} onChange={(v) => { setCategoryId(v); setPage(1); }} />
        </Group>
        <ScrollArea>
          <Table highlightOnHover verticalSpacing="sm" miw={760}>
            <Table.Thead>
              <Table.Tr><Table.Th w={60} /><Table.Th>Producto</Table.Th><Table.Th>Presentaciones</Table.Th><Table.Th>Precio</Table.Th><Table.Th>Disponible</Table.Th><Table.Th>Estado</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data?.items.map((p: any) => (
                <Table.Tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/productos/${p.id}`)}>
                  <Table.Td>{p.images[0] ? <Image src={p.images[0].url} w={44} h={44} radius="sm" fit="cover" /> : <Paper w={44} h={44} bg="gray.1" />}</Table.Td>
                  <Table.Td>
                    <Text fw={500} component={Link} to={`/productos/${p.id}`} c="inherit" td="none">{p.name}</Text>
                    <Group gap={4}>
                      <Text size="xs" c="dimmed">{p.brand?.name ?? 'Sin marca'}</Text>
                      {p.isKit && <Badge size="xs" color="cyan">Kit</Badge>}
                      {p.isNew && <Badge size="xs" color="teal">Novedad</Badge>}
                    </Group>
                  </Table.Td>
                  <Table.Td><Stack gap={2}>{p.variants.map((v: any) => <Text key={v.id} size="sm">{v.presentation} <Text span size="xs" c="dimmed">{v.sku}</Text></Text>)}</Stack></Table.Td>
                  <Table.Td><Stack gap={2}>{p.variants.map((v: any) => <Text key={v.id} size="sm">{v.onSale ? <><Text span td="line-through" c="dimmed" size="xs">{q(v.price)}</Text> <Text span c="red.8" fw={600}>{q(v.finalPrice)}</Text></> : q(v.price)}</Text>)}</Stack></Table.Td>
                  <Table.Td><Stack gap={2}>{p.variants.map((v: any) => <Badge key={v.id} variant="light" color={v.stock.sellable === 0 ? 'red' : v.lowStock ? 'orange' : 'green'}>{v.stock.available}{v.stock.committed ? ` (+${v.stock.committed} apartados)` : ''}</Badge>)}</Stack></Table.Td>
                  <Table.Td><YesNo value={p.visible} /></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
        {data && !data.items.length && <Text c="dimmed" ta="center" py="lg">No hay productos. Crea uno o usa la carga desde Excel.</Text>}
        {data && data.total > data.pageSize && <Group justify="center" mt="md"><Pagination total={Math.ceil(data.total / data.pageSize)} value={page} onChange={setPage} /></Group>}
      </Paper>
    </>
  );
}

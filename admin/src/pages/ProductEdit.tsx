import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ActionIcon, Badge, Button, Card, FileButton, Grid, Group, Image, MultiSelect, NumberInput, Paper, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput, Textarea, Title, ScrollArea, Alert,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconArrowLeft, IconArrowRight, IconPlus, IconTrash, IconUpload, IconWand, IconDeviceFloppy } from '@tabler/icons-react';
import { api, qs } from '../lib/api';
import { fail, ok, useAction, useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { PageHeader } from '../components/ui';
import { VariantSelect } from '../components/VariantSelect';
import { LotCost } from '../components/LotCost';
import { LotExpiry } from '../components/LotExpiry';
import { dateOnly, q } from '../lib/format';
import { OfferForm } from './Offers';

interface Variant { id?: number; sku: string; presentation: string; price: number | string; barcode?: string | null; lowStockThreshold?: number | null; visible?: boolean; [k: string]: any }
const emptyVariant = (): Variant => ({ sku: '', presentation: '', price: '', barcode: '', lowStockThreshold: null, visible: true });

export default function ProductEditPage() {
  const { id } = useParams();
  const isNew = id === 'nuevo';
  const nav = useNavigate();
  const { isAdmin } = useAuth();
  const { data: product, refetch } = useApi<any>(isNew ? null : `/admin/products/${id}`);
  const { data: brands = [] } = useApi<any[]>('/admin/brands');
  const { data: cats = [] } = useApi<any[]>('/admin/categories');
  const [form, setForm] = useState<any>({ name: '', brandId: null, categoryIds: [], visible: true, isNew: true, featured: false, isKit: false });
  const [variants, setVariants] = useState<Variant[]>([emptyVariant()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (product) {
      setForm({ ...product, categoryIds: product.categories.map((c: any) => c.id) });
      setVariants(product.variants.map((v: any) => ({ ...v, price: Number(v.price) })));
    }
  }, [product]);

  const set = (k: string, v: unknown) => setForm((f: any) => ({ ...f, [k]: v }));
  const setVar = (i: number, k: string, v: unknown) => setVariants((vs) => vs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const suggestSku = async (i: number) => {
    const v = variants[i];
    if (!form.name) return fail(new Error('Escribe primero el nombre del producto'));
    try {
      const r = await api.get<{ sku: string }>(`/admin/products/sku-suggestion${qs({ brandId: form.brandId, name: form.name, presentation: v.presentation })}`);
      setVar(i, 'sku', r.sku);
    } catch (e) {
      fail(e);
    }
  };

  const productBody = () => ({
    name: form.name, brandId: form.brandId, categoryIds: form.categoryIds, shortDescription: form.shortDescription || null, description: form.description || null,
    howToUse: form.howToUse || null, keyIngredients: form.keyIngredients || null, precautions: form.precautions || null,
    visible: form.visible, isNew: form.isNew, featured: form.featured, isKit: form.isKit,
  });
  const variantBody = (v: Variant) => ({ sku: v.sku || undefined, presentation: v.presentation, price: Number(v.price), barcode: v.barcode || null, lowStockThreshold: v.lowStockThreshold ?? null, visible: v.visible ?? true });

  const save = async () => {
    // Un precio vacío se convertía en Q0.00 y el producto quedaba gratis en la tienda.
    if (variants.some((v) => !String(v.presentation ?? '').trim())) return fail(new Error('Escribe la presentación (ej. 50 ml) de cada fila'));
    if (variants.some((v) => v.price === '' || v.price == null || !(Number(v.price) > 0))) return fail(new Error('Escribe el precio de cada presentación (mayor a Q0)'));
    setSaving(true);
    try {
      if (isNew) {
        const p = await api.post<any>('/admin/products', { ...productBody(), variants: variants.map(variantBody) });
        ok('Producto creado. Ahora puedes subir imágenes y cargar inventario.');
        nav(`/productos/${p.id}`, { replace: true });
      } else {
        await api.patch(`/admin/products/${id}`, productBody());
        for (const v of variants) {
          if (v.id) await api.patch(`/admin/products/variants/${v.id}`, variantBody(v));
          else await api.post(`/admin/products/${id}/variants`, variantBody(v));
        }
        ok('Cambios guardados');
        refetch();
      }
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  const removeVariant = (i: number) => {
    const v = variants[i];
    if (!v.id) return setVariants((vs) => vs.filter((_, j) => j !== i));
    modals.openConfirmModal({
      title: '¿Eliminar presentación?', children: <Text size="sm">Si ya tiene inventario o ventas, se ocultará en lugar de eliminarse.</Text>, confirmProps: { color: 'red' },
      onConfirm: () => api.del<any>(`/admin/products/variants/${v.id}`).then((r) => { ok(r?.message ?? 'Eliminada'); refetch(); }).catch(fail),
    });
  };

  const removeProduct = () => modals.openConfirmModal({
    title: '¿Eliminar producto?', children: <Text size="sm">Si tiene historial de inventario o ventas, se ocultará de la tienda en lugar de eliminarse.</Text>, confirmProps: { color: 'red' },
    onConfirm: () => api.del<any>(`/admin/products/${id}`).then((r) => { ok(r?.message ?? 'Producto eliminado'); nav('/productos'); }).catch(fail),
  });

  if (!isNew && !product) return null;
  const ro = !isAdmin;

  return (
    <>
      <PageHeader
        title={isNew ? 'Nuevo producto' : product.name}
        actions={<>
          <Button variant="default" onClick={() => nav('/productos')}>Volver</Button>
          {!isNew && isAdmin && <Button variant="subtle" color="red" onClick={removeProduct}>Eliminar</Button>}
          {isAdmin && <Button leftSection={<IconDeviceFloppy size={16} />} loading={saving} onClick={save}>Guardar</Button>}
        </>}
      />
      <Grid>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md" mb="md">
            <Stack>
              <TextInput label="Nombre" required value={form.name} readOnly={ro} onChange={(e) => set('name', e.currentTarget.value)} />
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <Select label="Marca" searchable clearable disabled={ro} data={brands.map((b) => ({ value: String(b.id), label: b.name }))} value={form.brandId ? String(form.brandId) : null} onChange={(v) => set('brandId', v ? Number(v) : null)} />
                <MultiSelect label="Categorías" searchable disabled={ro} data={cats.map((c) => ({ value: String(c.id), label: c.name }))} value={form.categoryIds.map(String)} onChange={(v) => set('categoryIds', v.map(Number))} />
              </SimpleGrid>
              <TextInput label="Descripción corta" description="Aparece en la tarjeta del producto" value={form.shortDescription ?? ''} readOnly={ro} onChange={(e) => set('shortDescription', e.currentTarget.value)} />
              <Tabs defaultValue="desc">
                <Tabs.List>
                  <Tabs.Tab value="desc">Descripción</Tabs.Tab>
                  <Tabs.Tab value="use">Modo de uso</Tabs.Tab>
                  <Tabs.Tab value="ing">Ingredientes clave</Tabs.Tab>
                  <Tabs.Tab value="pre">Precauciones</Tabs.Tab>
                </Tabs.List>
                {[['desc', 'description'], ['use', 'howToUse'], ['ing', 'keyIngredients'], ['pre', 'precautions']].map(([tab, key]) => (
                  <Tabs.Panel key={tab} value={tab} pt="xs">
                    <Textarea autosize minRows={4} maxRows={16} value={form[key] ?? ''} readOnly={ro} onChange={(e) => set(key, e.currentTarget.value)} />
                  </Tabs.Panel>
                ))}
              </Tabs>
              <Group>
                <Switch label="Visible en la tienda" checked={form.visible} disabled={ro} onChange={(e) => set('visible', e.currentTarget.checked)} />
                <Switch label="Etiqueta Novedad" checked={form.isNew} disabled={ro} onChange={(e) => set('isNew', e.currentTarget.checked)} />
                <Switch label="Destacado en portada" checked={form.featured} disabled={ro} onChange={(e) => set('featured', e.currentTarget.checked)} />
                <Switch label="Es un kit" checked={form.isKit} disabled={ro} onChange={(e) => set('isKit', e.currentTarget.checked)} />
              </Group>
            </Stack>
          </Paper>

          <Paper withBorder p="md" mb="md">
            <Group justify="space-between" mb="sm">
              <div><Title order={5}>Presentaciones</Title><Text size="sm" c="dimmed">Cada tamaño tiene su SKU, precio y existencia. Deja el SKU vacío y se generará solo.</Text></div>
              {isAdmin && <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setVariants((v) => [...v, emptyVariant()])}>Agregar</Button>}
            </Group>
            <ScrollArea>
              <Table miw={720} verticalSpacing={4}>
                <Table.Thead><Table.Tr><Table.Th>Presentación</Table.Th><Table.Th>SKU</Table.Th><Table.Th>Precio (Q)</Table.Th><Table.Th>Cód. barras</Table.Th><Table.Th>Mín. stock</Table.Th><Table.Th>Disp.</Table.Th><Table.Th>Visible</Table.Th><Table.Th /></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {variants.map((v, i) => (
                    <Table.Tr key={v.id ?? `n${i}`}>
                      <Table.Td><TextInput size="xs" placeholder="20 oz" value={v.presentation} readOnly={ro} onChange={(e) => setVar(i, 'presentation', e.currentTarget.value)} /></Table.Td>
                      <Table.Td>
                        <TextInput size="xs" miw={150} placeholder="Automático" value={v.sku} readOnly={ro} onChange={(e) => setVar(i, 'sku', e.currentTarget.value.toUpperCase())}
                          rightSection={isAdmin && <ActionIcon size="sm" variant="subtle" title="Sugerir SKU" onClick={() => suggestSku(i)}><IconWand size={14} /></ActionIcon>} />
                      </Table.Td>
                      <Table.Td><NumberInput size="xs" min={0} decimalScale={2} hideControls value={v.price} readOnly={ro} onChange={(x) => setVar(i, 'price', x)} w={90} /></Table.Td>
                      <Table.Td><TextInput size="xs" value={v.barcode ?? ''} readOnly={ro} onChange={(e) => setVar(i, 'barcode', e.currentTarget.value)} /></Table.Td>
                      <Table.Td><NumberInput size="xs" min={0} hideControls placeholder="General" value={v.lowStockThreshold ?? ''} readOnly={ro} onChange={(x) => setVar(i, 'lowStockThreshold', x === '' ? null : Number(x))} w={80} /></Table.Td>
                      <Table.Td>{v.stock ? <Badge variant="light" color={v.lowStock ? 'orange' : 'green'}>{v.stock.available}</Badge> : '—'}</Table.Td>
                      <Table.Td><Switch size="xs" checked={v.visible ?? true} disabled={ro} onChange={(e) => setVar(i, 'visible', e.currentTarget.checked)} /></Table.Td>
                      <Table.Td>{isAdmin && variants.length > 1 && <ActionIcon color="red" variant="subtle" onClick={() => removeVariant(i)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </Paper>

          {!isNew && form.isKit && <KitEditor product={product} onSaved={refetch} />}
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 5 }}>
          {isNew ? (
            <Alert color="brand">Guarda el producto para subir imágenes, registrar inventario y crear ofertas.</Alert>
          ) : (
            <>
              <ImagesCard product={product} onChange={refetch} readOnly={ro} />
              {isAdmin && <OffersCard product={product} onChange={refetch} />}
              <LotsCard product={product} />
            </>
          )}
        </Grid.Col>
      </Grid>
    </>
  );
}

function ImagesCard({ product, onChange, readOnly }: { product: any; onChange: () => void; readOnly: boolean }) {
  const { data: settings } = useApi<any>(readOnly ? null : '/admin/site/settings');
  const max = settings?.values.maxImagesPerProduct ?? 3;
  const imgs = product.images as any[];
  const upload = async (files: File[]) => {
    if (!files.length) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('images', f));
    try {
      await api.post(`/admin/products/${product.id}/images`, fd);
      ok('Imágenes subidas');
      onChange();
    } catch (e) {
      fail(e);
    }
  };
  const move = async (i: number, d: number) => {
    const ids = imgs.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    await api.put(`/admin/products/${product.id}/images/order`, { ids }).catch(fail);
    onChange();
  };
  return (
    <Paper withBorder p="md" mb="md">
      <Group justify="space-between" mb="sm">
        <div><Title order={5}>Imágenes</Title><Text size="xs" c="dimmed">Hasta {max}. La primera es la portada. JPG, PNG o WEBP de máximo 5 MB.</Text></div>
        {!readOnly && imgs.length < max && (
          <FileButton multiple accept="image/png,image/jpeg,image/webp" onChange={upload}>
            {(p) => <Button {...p} size="xs" variant="light" leftSection={<IconUpload size={14} />}>Subir</Button>}
          </FileButton>
        )}
      </Group>
      <SimpleGrid cols={3}>
        {imgs.map((img, i) => (
          <Card key={img.id} withBorder p={4}>
            <Image src={img.url} h={100} fit="contain" />
            {i === 0 && <Badge size="xs" pos="absolute" top={6} left={6}>Portada</Badge>}
            {!readOnly && (
              <Group justify="center" gap={2} mt={4}>
                <ActionIcon size="sm" variant="subtle" disabled={i === 0} onClick={() => move(i, -1)}><IconArrowLeft size={14} /></ActionIcon>
                <ActionIcon size="sm" variant="subtle" color="red" onClick={() => api.del(`/admin/products/images/${img.id}`).then(onChange).catch(fail)}><IconTrash size={14} /></ActionIcon>
                <ActionIcon size="sm" variant="subtle" disabled={i === imgs.length - 1} onClick={() => move(i, 1)}><IconArrowRight size={14} /></ActionIcon>
              </Group>
            )}
          </Card>
        ))}
      </SimpleGrid>
      {!imgs.length && <Text size="sm" c="dimmed">Sin imágenes</Text>}
    </Paper>
  );
}

function OffersCard({ product, onChange }: { product: any; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const offers = product.variants.flatMap((v: any) => v.offers.map((o: any) => ({ ...o, variant: v })));
  const del = useAction((oid: number) => api.del(`/admin/offers/${oid}`), { success: 'Oferta eliminada', invalidate: ['/admin/products', '/admin/offers'] });
  return (
    <Paper withBorder p="md" mb="md">
      <Group justify="space-between" mb="sm">
        <Title order={5}>Ofertas</Title>
        <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setAdding(true)}>Nueva oferta</Button>
      </Group>
      {offers.map((o: any) => (
        <Group key={o.id} justify="space-between" py={4}>
          <Text size="sm">{o.variant.presentation}: {o.type === 'PERCENT' ? `${Number(o.value)}% de descuento` : `precio ${q(o.value)}`} {o.endsAt && <Text span c="dimmed" size="xs">hasta {dateOnly(o.endsAt)}</Text>}</Text>
          <Group gap={4}>{o.active ? <Badge size="xs" color="green">Activa</Badge> : <Badge size="xs" color="gray">Inactiva</Badge>}<ActionIcon size="sm" color="red" variant="subtle" onClick={() => del.mutate(o.id, { onSuccess: onChange })}><IconTrash size={14} /></ActionIcon></Group>
        </Group>
      ))}
      {!offers.length && <Text size="sm" c="dimmed">Sin ofertas</Text>}
      <OfferForm opened={adding} onClose={() => { setAdding(false); onChange(); }} variants={product.variants.map((v: any) => ({ value: String(v.id), label: `${v.presentation} (${q(v.price)})` }))} />
    </Paper>
  );
}

function LotsCard({ product }: { product: any }) {
  const nav = useNavigate();
  const { isAdmin } = useAuth();
  const ids = product.variants.map((v: any) => v.id);
  const { data } = useApi<any>(`/admin/inventory/lots${qs({ productId: product.id, pageSize: 100, withStock: 'true' })}`);
  const lots = data?.items ?? [];
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Title order={5}>Lotes en existencia</Title>
        <Button size="xs" variant="light" onClick={() => nav(`/inventario?variantId=${ids[0]}`)}>Registrar entrada o ajuste</Button>
      </Group>
      <ScrollArea>
        <Table miw={360}>
          <Table.Thead><Table.Tr><Table.Th>Presentación</Table.Th><Table.Th>Lote</Table.Th><Table.Th>Vence</Table.Th><Table.Th>Unid.</Table.Th>{isAdmin && <Table.Th>Costo</Table.Th>}</Table.Tr></Table.Thead>
          <Table.Tbody>
            {lots.map((l: any) => (
              <Table.Tr key={l.id}><Table.Td>{l.variant.presentation}</Table.Td><Table.Td>{l.lotCode}</Table.Td><Table.Td><LotExpiry lot={l} /></Table.Td><Table.Td>{l.quantityOnHand}</Table.Td>{isAdmin && <Table.Td><LotCost lot={l} /></Table.Td>}</Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {!lots.length && <Text size="sm" c="dimmed">Sin existencia</Text>}
    </Paper>
  );
}

function KitEditor({ product, onSaved }: { product: any; onSaved: () => void }) {
  const variant = product.variants[0];
  const [items, setItems] = useState<{ variantId: number | null; quantity: number; label?: string }[]>(
    variant?.kitComponents?.map((k: any) => ({ variantId: k.componentVariantId, quantity: k.quantity, label: `${k.component.product.name} · ${k.component.presentation}` })) ?? [],
  );
  if (!variant?.id) return null;
  return (
    <Paper withBorder p="md" mb="md">
      <Title order={5}>Contenido del kit</Title>
      <Text size="sm" c="dimmed" mb="sm">Al despachar el kit se descuenta el inventario de cada producto que lo forma.</Text>
      <Stack>
        {items.map((it, i) => (
          <Group key={i} align="flex-end" wrap="nowrap">
            <div style={{ flex: 1 }}>{it.label && it.variantId ? <TextInput label="Producto" readOnly value={it.label} /> : <VariantSelect excludeKits value={it.variantId} onChange={(vid) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, variantId: vid } : x)))} />}</div>
            <NumberInput label="Cant." min={1} w={80} value={it.quantity} onChange={(x) => setItems((xs) => xs.map((y, j) => (j === i ? { ...y, quantity: Number(x) || 1 } : y)))} />
            <ActionIcon color="red" variant="subtle" mb={6} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><IconTrash size={16} /></ActionIcon>
          </Group>
        ))}
        <Group>
          <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} onClick={() => setItems((x) => [...x, { variantId: null, quantity: 1 }])}>Agregar producto</Button>
          <Button size="xs" onClick={() => api.put(`/admin/products/variants/${variant.id}/kit`, { components: items.filter((x) => x.variantId).map((x) => ({ variantId: x.variantId, quantity: x.quantity })) }).then(() => { ok('Kit guardado'); onSaved(); }).catch(fail)}>Guardar contenido</Button>
        </Group>
      </Stack>
    </Paper>
  );
}

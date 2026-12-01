import { useEffect, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Group, Image, Modal, MultiSelect, Paper, Select, Stack, Switch, Table, Tabs, Text, TextInput, Textarea, ScrollArea } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { IconArrowDown, IconArrowUp, IconPencil, IconPlus, IconTool, IconTrash } from '@tabler/icons-react';
import { Crud } from '../components/Crud';
import { ImageField, PageHeader, YesNo } from '../components/ui';
import { api } from '../lib/api';
import { ok, useAction, useApi } from '../lib/hooks';
import { dateTime } from '../lib/format';

export default function SitePage() {
  const { data: maintenance } = useApi<Maintenance>('/admin/site/maintenance');
  return (
    <>
      <PageHeader title="Sitio web" description="Controla qué se ve en la tienda: banners, secciones de la portada, menú, botones, páginas, redes sociales y modo mantenimiento." />
      {maintenance?.active && (
        <Alert color="orange" icon={<IconTool size={18} />} mb="md" title="La tienda está en mantenimiento">
          Los clientes ven la página de mantenimiento. Puedes apagarla en la pestaña Mantenimiento.
        </Alert>
      )}
      <Tabs defaultValue="banners" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="banners">Banners</Tabs.Tab>
          <Tabs.Tab value="sections">Secciones de portada</Tabs.Tab>
          <Tabs.Tab value="menu">Menú y botones</Tabs.Tab>
          <Tabs.Tab value="pages">Páginas</Tabs.Tab>
          <Tabs.Tab value="social">Redes sociales</Tabs.Tab>
          <Tabs.Tab value="maintenance" rightSection={maintenance?.active ? <Badge size="xs" color="orange">Activo</Badge> : undefined}>Mantenimiento</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="banners">
          <Crud embedded title="Banners" description="Programa campañas con fecha de inicio y fin (por ejemplo, Black Week)." endpoint="/admin/site/banners"
            defaults={{ visible: true, sortOrder: 0 }}
            columns={[
              { label: 'Imagen', render: (r) => <Image src={r.imageUrl} h={40} w={90} fit="cover" radius="sm" /> },
              { label: 'Título', render: (r) => r.title },
              { label: 'Vigencia', render: (r) => <Text size="xs">{dateTime(r.startsAt)} → {dateTime(r.endsAt)}</Text> },
              { label: 'Orden', render: (r) => r.sortOrder },
              { label: 'Estado', render: (r) => <YesNo value={r.visible} /> },
            ]}
            fields={[
              { name: 'title', label: 'Título (interno y texto alternativo)', type: 'text', required: true },
              { name: 'imageUrl', label: 'Imagen para escritorio', type: 'image' },
              { name: 'mobileImageUrl', label: 'Imagen para celular (opcional)', type: 'image' },
              { name: 'linkUrl', label: 'Enlace al hacer clic', type: 'text', description: 'Ruta interna como /ofertas o un enlace https' },
              { name: 'startsAt', label: 'Mostrar desde', type: 'datetime' },
              { name: 'endsAt', label: 'Mostrar hasta', type: 'datetime', endOfDay: true },
              { name: 'sortOrder', label: 'Orden', type: 'number', min: 0 },
              { name: 'visible', label: 'Visible', type: 'switch' },
            ]} />
        </Tabs.Panel>
        <Tabs.Panel value="sections"><SectionsEditor /></Tabs.Panel>
        <Tabs.Panel value="menu">
          <Crud embedded title="Menú y botones" description="Encabezado y pie de página. Marca “Botón” para destacarlo." endpoint="/admin/site/menu"
            defaults={{ location: 'HEADER', visible: true, isButton: false, sortOrder: 0 }}
            columns={[
              { label: 'Ubicación', render: (r) => (r.location === 'HEADER' ? 'Encabezado' : 'Pie de página') },
              { label: 'Texto', render: (r) => r.label },
              { label: 'Enlace', render: (r) => r.url },
              { label: 'Tipo', render: (r) => (r.isButton ? <Badge>Botón</Badge> : 'Enlace') },
              { label: 'Orden', render: (r) => r.sortOrder },
              { label: 'Estado', render: (r) => <YesNo value={r.visible} /> },
            ]}
            fields={[
              { name: 'location', label: 'Ubicación', type: 'select', options: [{ value: 'HEADER', label: 'Encabezado' }, { value: 'FOOTER', label: 'Pie de página' }] },
              { name: 'label', label: 'Texto', type: 'text', required: true },
              { name: 'url', label: 'Enlace', type: 'text', required: true, description: 'Ruta interna como /tienda o un enlace https' },
              { name: 'isButton', label: 'Mostrar como botón', type: 'switch' },
              { name: 'sortOrder', label: 'Orden', type: 'number', min: 0 },
              { name: 'visible', label: 'Visible', type: 'switch' },
            ]} />
        </Tabs.Panel>
        <Tabs.Panel value="pages">
          <Crud embedded title="Páginas informativas" description="Políticas, cómo comprar, envíos..." endpoint="/admin/site/pages"
            defaults={{ visible: true, content: '' }}
            columns={[{ label: 'Título', render: (r) => r.title }, { label: 'Dirección', render: (r) => `/pagina/${r.slug}` }, { label: 'Estado', render: (r) => <YesNo value={r.visible} /> }]}
            fields={[
              { name: 'title', label: 'Título', type: 'text', required: true },
              { name: 'slug', label: 'Dirección', type: 'text', required: true, description: 'Minúsculas y guiones, ej. politicas-de-envio' },
              { name: 'content', label: 'Contenido', type: 'textarea', description: 'Acepta HTML básico: <p>, <b>, <ul>, <a>...' },
              { name: 'visible', label: 'Visible', type: 'switch' },
            ]} />
        </Tabs.Panel>
        <Tabs.Panel value="social">
          <Crud embedded title="Redes sociales" endpoint="/admin/site/social" defaults={{ visible: true, sortOrder: 0 }}
            columns={[{ label: 'Red', render: (r) => r.network }, { label: 'Enlace', render: (r) => r.url }, { label: 'Estado', render: (r) => <YesNo value={r.visible} /> }]}
            fields={[
              { name: 'network', label: 'Red', type: 'select', options: ['facebook', 'instagram', 'tiktok', 'youtube', 'x'].map((v) => ({ value: v, label: v })) },
              { name: 'url', label: 'Enlace (https)', type: 'text', required: true },
              { name: 'sortOrder', label: 'Orden', type: 'number', min: 0 },
              { name: 'visible', label: 'Visible', type: 'switch' },
            ]} />
        </Tabs.Panel>
        <Tabs.Panel value="maintenance">{maintenance && <MaintenanceEditor initial={maintenance} />}</Tabs.Panel>
      </Tabs>
    </>
  );
}

type Maintenance = {
  enabled: boolean;
  active: boolean;
  title: string;
  message: string;
  imageUrl: string | null;
  returnAt: string | null;
  autoDisable: boolean;
  showContact: boolean;
  allowStaffPreview: boolean;
};

function MaintenanceEditor({ initial }: { initial: Maintenance }) {
  const [m, setM] = useState(initial);
  const set = <K extends keyof Maintenance>(k: K, v: Maintenance[K]) => setM((p) => ({ ...p, [k]: v }));
  const save = useAction((b: Omit<Maintenance, 'active'>) => api.put('/admin/site/maintenance', b), { invalidate: ['/admin/site/maintenance'] });
  const persist = (next: Maintenance, msg: string) => {
    const b: Omit<Maintenance, 'active'> & { active?: boolean } = { ...next };
    delete b.active;
    save.mutate(b, { onSuccess: () => { setM(next); ok(msg); } });
  };
  const returnDate = m.returnAt ? new Date(m.returnAt) : null;
  return (
    <Group align="flex-start" gap="lg" wrap="wrap">
      <Paper withBorder p="md" style={{ flex: '1 1 380px' }}>
        <Stack>
          <Group justify="space-between" wrap="nowrap">
            <div>
              <Text fw={600}>Página de mantenimiento</Text>
              <Text size="sm" c="dimmed">Mientras esté activa, los clientes verán este aviso en lugar de la tienda. El panel sigue funcionando.</Text>
            </div>
            <Switch size="lg" color="orange" checked={m.enabled} disabled={save.isPending}
              onLabel="ON" offLabel="OFF"
              onChange={(e) => {
                const enabled = e.currentTarget.checked;
                persist({ ...m, enabled }, enabled ? 'Modo mantenimiento activado' : 'La tienda volvió a estar disponible');
              }} />
          </Group>
          <TextInput label="Título" required maxLength={120} value={m.title} onChange={(e) => set('title', e.currentTarget.value)} />
          <Textarea label="Mensaje para los clientes" autosize minRows={3} maxLength={1000} value={m.message} onChange={(e) => set('message', e.currentTarget.value)} description="Texto simple, sin HTML." />
          <ImageField label="Imagen (opcional)" value={m.imageUrl} onChange={(url) => set('imageUrl', url)} />
          {m.imageUrl && <Button variant="subtle" size="xs" color="red" w="fit-content" onClick={() => set('imageUrl', null)}>Quitar imagen</Button>}
          <DateTimePicker label="Fecha estimada de regreso (opcional)" clearable valueFormat="DD/MM/YYYY HH:mm" value={returnDate}
            onChange={(d) => setM((p) => ({ ...p, returnAt: d ? d.toISOString() : null, autoDisable: d ? p.autoDisable : false }))} />
          <Switch label="Apagar el mantenimiento automáticamente en esa fecha" disabled={!m.returnAt} checked={m.autoDisable} onChange={(e) => set('autoDisable', e.currentTarget.checked)} />
          <Switch label="Mostrar WhatsApp y redes sociales en la página" checked={m.showContact} onChange={(e) => set('showContact', e.currentTarget.checked)} />
          <Switch label="Permitir que los usuarios del panel vean la tienda normal (vista previa)" checked={m.allowStaffPreview} onChange={(e) => set('allowStaffPreview', e.currentTarget.checked)}
            description="Útil para revisar cambios antes de abrir la tienda. Requiere haber iniciado sesión en el panel." />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setM(initial)}>Descartar cambios</Button>
            <Button loading={save.isPending} onClick={() => persist(m, 'Página de mantenimiento guardada')}>Guardar</Button>
          </Group>
        </Stack>
      </Paper>
      <Paper withBorder p="xl" style={{ flex: '1 1 320px' }}>
        <Text size="xs" c="dimmed" tt="uppercase" mb="sm">Vista previa</Text>
        <Stack align="center" gap="sm" ta="center">
          {m.imageUrl && <Image src={m.imageUrl} mah={180} w="auto" fit="contain" radius="md" />}
          <Text fw={700} size="xl">{m.title || 'Título'}</Text>
          <Text size="sm" style={{ whiteSpace: 'pre-line' }}>{m.message}</Text>
          {returnDate && <Text size="sm" c="dimmed">Volvemos el {dateTime(m.returnAt)}</Text>}
          {m.showContact && <Text size="xs" c="dimmed">WhatsApp y redes sociales configurados</Text>}
          <Badge variant="light" color={m.enabled ? 'orange' : 'gray'}>{m.enabled ? 'Activo' : 'Inactivo'}</Badge>
        </Stack>
      </Paper>
    </Group>
  );
}

const TYPES = [
  { value: 'HERO_BANNERS', label: 'Banners principales' },
  { value: 'CATEGORY_GRID', label: 'Accesos a categorías' },
  { value: 'BRAND_LOGOS', label: 'Logos de marcas' },
  { value: 'PRODUCT_CAROUSEL', label: 'Carrusel de productos' },
  { value: 'OFFERS', label: 'Productos en oferta (automático)' },
  { value: 'CUSTOM_HTML', label: 'Texto libre' },
];

function SectionsEditor() {
  const { data = [] } = useApi<any[]>('/admin/site/sections');
  const [editing, setEditing] = useState<any>(null);
  const reorder = useAction((ids: number[]) => api.put('/admin/site/sections/order', { ids }), { invalidate: ['/admin/site/sections'] });
  const toggle = useAction(({ id, visible }: any) => api.patch(`/admin/site/sections/${id}`, { visible }), { invalidate: ['/admin/site/sections'] });
  const del = useAction((id: number) => api.del(`/admin/site/sections/${id}`), { success: 'Sección eliminada', invalidate: ['/admin/site/sections'] });
  const move = (i: number, d: number) => {
    const ids = data.map((s) => s.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.mutate(ids);
  };
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <div><Text fw={600}>Secciones de la portada</Text><Text size="sm" c="dimmed">Se muestran en este orden. Apaga una para ocultarla sin borrarla.</Text></div>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing({ title: '', type: 'PRODUCT_CAROUSEL', visible: true, items: [] })}>Agregar sección</Button>
      </Group>
      <ScrollArea>
        <Table miw={560}>
          <Table.Tbody>
            {data.map((s, i) => (
              <Table.Tr key={s.id}>
                <Table.Td w={70}><Group gap={0}><ActionIcon variant="subtle" disabled={i === 0} onClick={() => move(i, -1)}><IconArrowUp size={16} /></ActionIcon><ActionIcon variant="subtle" disabled={i === data.length - 1} onClick={() => move(i, 1)}><IconArrowDown size={16} /></ActionIcon></Group></Table.Td>
                <Table.Td><Text fw={500}>{s.title}</Text><Text size="xs" c="dimmed">{TYPES.find((t) => t.value === s.type)?.label}{s.items.length ? ` · ${s.items.length} elementos` : ''}</Text></Table.Td>
                <Table.Td w={80}><Switch checked={s.visible} onChange={(e) => toggle.mutate({ id: s.id, visible: e.currentTarget.checked })} /></Table.Td>
                <Table.Td w={80}><Group gap={4}><ActionIcon variant="subtle" onClick={() => setEditing(s)}><IconPencil size={16} /></ActionIcon><ActionIcon variant="subtle" color="red" onClick={() => del.mutate(s.id)}><IconTrash size={16} /></ActionIcon></Group></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {editing && <SectionModal section={editing} onClose={() => setEditing(null)} />}
    </Paper>
  );
}

function SectionModal({ section, onClose }: { section: any; onClose: () => void }) {
  const [s, setS] = useState(section);
  const { data: products } = useApi<any>('/admin/products?pageSize=100');
  const { data: cats = [] } = useApi<any[]>('/admin/categories');
  const { data: brands = [] } = useApi<any[]>('/admin/brands');
  const key = s.type === 'PRODUCT_CAROUSEL' ? 'productId' : s.type === 'CATEGORY_GRID' ? 'categoryId' : s.type === 'BRAND_LOGOS' ? 'brandId' : null;
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => { if (key) setSelected((section.items ?? []).map((it: any) => it[key]).filter(Boolean).map(String)); }, [key, section]);
  const options = key === 'productId' ? (products?.items ?? []).map((p: any) => ({ value: String(p.id), label: p.name })) : key === 'categoryId' ? cats.map((c) => ({ value: String(c.id), label: c.name })) : brands.map((b) => ({ value: String(b.id), label: b.name }));
  const save = useAction((b: any) => (s.id ? api.patch(`/admin/site/sections/${s.id}`, b) : api.post('/admin/site/sections', b)), { success: 'Sección guardada', invalidate: ['/admin/site/sections'] });
  return (
    <Modal opened onClose={onClose} title={s.id ? 'Editar sección' : 'Nueva sección'} size="lg">
      <Stack>
        <TextInput label="Título visible" value={s.title} onChange={(e) => setS({ ...s, title: e.currentTarget.value })} />
        <Select label="Tipo" data={TYPES} value={s.type} onChange={(v) => setS({ ...s, type: v })} />
        {key && <MultiSelect label="Elementos (en este orden)" searchable data={options} value={selected} onChange={setSelected} description="Si lo dejas vacío, la tienda mostrará los destacados." />}
        {s.type === 'CUSTOM_HTML' && <Textarea label="Contenido" autosize minRows={4} value={s.content ?? ''} onChange={(e) => setS({ ...s, content: e.currentTarget.value })} />}
        <Switch label="Visible" checked={s.visible} onChange={(e) => setS({ ...s, visible: e.currentTarget.checked })} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={() => save.mutate({ title: s.title, type: s.type, visible: s.visible, content: s.content ?? null, items: key ? selected.map((v) => ({ [key]: Number(v) })) : [] }, { onSuccess: onClose })}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

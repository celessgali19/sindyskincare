import { useEffect, useState } from 'react';
import { ActionIcon, Button, Group, NumberInput, Paper, SimpleGrid, Stack, Switch, Text, Textarea, TextInput, Title } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { api } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { PageHeader } from '../components/ui';

export default function SettingsPage() {
  const { data } = useApi<any>('/admin/site/settings');
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (data) setS(data.values); }, [data]);
  const save = useAction((b: any) => api.patch('/admin/site/settings', b), { success: 'Configuración guardada', invalidate: ['/admin'] });
  if (!s) return null;
  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });
  const setBank = (i: number, k: string, v: string) => set('bankAccounts', s.bankAccounts.map((b: any, j: number) => (j === i ? { ...b, [k]: v } : b)));
  return (
    <>
      <PageHeader title="Configuración" actions={<Button loading={save.isPending} onClick={() => save.mutate(s)}>Guardar cambios</Button>} />
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Paper withBorder p="md">
          <Title order={5} mb="sm">Inventario y alertas</Title>
          <Stack>
            <NumberInput label="Alertar vencimientos con anticipación de (días)" min={1} max={730} value={s.expiryAlertDays} onChange={(v) => set('expiryAlertDays', Number(v))} />
            <NumberInput label="Stock mínimo general" description="Cada presentación puede tener su propio mínimo. La tienda muestra «Últimas unidades» con esta cantidad o menos" min={0} value={s.lowStockDefault} onChange={(v) => set('lowStockDefault', Number(v))} />
            <Switch label="Ocultar de la tienda los lotes vencidos" description="No cuentan como existencia vendible" checked={s.hideExpiredLots} onChange={(e) => set('hideExpiredLots', e.currentTarget.checked)} />
            <NumberInput label="Imágenes máximas por producto" min={1} max={10} value={s.maxImagesPerProduct} onChange={(v) => set('maxImagesPerProduct', Number(v))} />
          </Stack>
        </Paper>
        <Paper withBorder p="md">
          <Title order={5} mb="sm">Tienda y envíos</Title>
          <Stack>
            <TextInput label="Nombre de la tienda" value={s.storeName} onChange={(e) => set('storeName', e.currentTarget.value)} />
            <SimpleGrid cols={2}>
              <NumberInput label="Envío gratis desde (Q)" min={0} value={s.freeShippingFrom} onChange={(v) => set('freeShippingFrom', Number(v))} />
              <NumberInput label="Costo de envío (Q)" min={0} decimalScale={2} value={s.shippingCost} onChange={(v) => set('shippingCost', Number(v))} />
            </SimpleGrid>
            <Switch label="Mostrar barra de anuncio" checked={s.announcementBar.visible} onChange={(e) => set('announcementBar', { ...s.announcementBar, visible: e.currentTarget.checked })} />
            <TextInput label="Texto de la barra de anuncio" value={s.announcementBar.text} onChange={(e) => set('announcementBar', { ...s.announcementBar, text: e.currentTarget.value })} />
            <Switch label="Mostrar botón flotante de WhatsApp" checked={s.whatsapp.visible} onChange={(e) => set('whatsapp', { ...s.whatsapp, visible: e.currentTarget.checked })} />
            <SimpleGrid cols={2}>
              <TextInput label="Número de WhatsApp" placeholder="50255555555" error={!s.whatsapp.number ? 'Sin número, el cliente no puede enviarte su pedido al terminar la compra' : undefined} value={s.whatsapp.number} onChange={(e) => set('whatsapp', { ...s.whatsapp, number: e.currentTarget.value.replace(/[^\d+]/g, '') })} />
              <TextInput label="Mensaje inicial" value={s.whatsapp.message} onChange={(e) => set('whatsapp', { ...s.whatsapp, message: e.currentTarget.value })} />
            </SimpleGrid>
          </Stack>
        </Paper>
        <Paper withBorder p="md">
          <Group justify="space-between" mb="sm">
            <div><Title order={5}>Cuentas para transferencia</Title><Text size="sm" c="dimmed">Se muestran al cliente al finalizar la compra.</Text></div>
            <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => set('bankAccounts', [...s.bankAccounts, { bank: '', accountName: '', accountNumber: '', accountType: 'Monetaria' }])}>Agregar</Button>
          </Group>
          <Stack>
            {s.bankAccounts.map((b: any, i: number) => (
              <Group key={i} align="flex-end" wrap="wrap">
                <TextInput label="Banco" value={b.bank} onChange={(e) => setBank(i, 'bank', e.currentTarget.value)} w={130} />
                <TextInput label="A nombre de" value={b.accountName} onChange={(e) => setBank(i, 'accountName', e.currentTarget.value)} w={160} />
                <TextInput label="No. de cuenta" value={b.accountNumber} onChange={(e) => setBank(i, 'accountNumber', e.currentTarget.value)} w={140} />
                <TextInput label="Tipo" value={b.accountType} onChange={(e) => setBank(i, 'accountType', e.currentTarget.value)} w={110} />
                <ActionIcon color="red" variant="subtle" mb={6} onClick={() => set('bankAccounts', s.bankAccounts.filter((_: any, j: number) => j !== i))}><IconTrash size={16} /></ActionIcon>
              </Group>
            ))}
            {!s.bankAccounts.length && <Text size="sm" c="dimmed">Sin cuentas</Text>}
          </Stack>
        </Paper>
        <Paper withBorder p="md">
          <Title order={5} mb="sm">Tienda en línea</Title>
          <Stack>
            <NumberInput label="Productos por página en el catálogo" min={4} max={60} value={s.productsPerPage} onChange={(v) => set('productsPerPage', Number(v))} />
            <Switch label="Permitir recoger en tienda" description="El cliente lo elige al finalizar la compra y no paga envío" checked={s.pickup.enabled} onChange={(e) => set('pickup', { ...s.pickup, enabled: e.currentTarget.checked })} />
            <Textarea label="Dirección para recoger" autosize minRows={2} placeholder="Ej. 5a avenida 10-20 zona 1, Guatemala" value={s.pickup.address} onChange={(e) => set('pickup', { ...s.pickup, address: e.currentTarget.value })} description={s.pickup.enabled && !s.pickup.address ? 'Escribe la dirección para que la opción aparezca en la tienda' : undefined} />
            <TextInput label="Horario para recoger" placeholder="Lunes a viernes de 9:00 a 17:00" value={s.pickup.hours} onChange={(e) => set('pickup', { ...s.pickup, hours: e.currentTarget.value })} />
            <TextInput label="Enlace de Google Maps (opcional)" placeholder="https://maps.app.goo.gl/..." value={s.pickup.mapUrl} onChange={(e) => set('pickup', { ...s.pickup, mapUrl: e.currentTarget.value })} />
          </Stack>
        </Paper>
      </SimpleGrid>
    </>
  );
}

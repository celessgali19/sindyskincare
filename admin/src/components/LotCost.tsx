import { useState } from 'react';
import { ActionIcon, Badge, Button, Group, NumberInput, Popover, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconPencil } from '@tabler/icons-react';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { q } from '../lib/format';

/**
 * Costo unitario de un lote con lápiz para registrarlo o corregirlo (solo administradores).
 * Un lote puede entrar sin costo: se muestra "Sin costo" y los reportes lo marcan como pendiente.
 */
export function LotCost({ lot }: { lot: { id: number; lotCode: string; unitCost: string | number | null } }) {
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState<string | number>(lot.unitCost ?? '');
  const [reason, setReason] = useState('');
  const save = useAction((b: { unitCost: number; reason: string | null }) => api.patch(`/admin/inventory/lots/${lot.id}`, b), {
    success: 'Costo registrado',
    invalidate: ['/admin/inventory', '/admin/products', '/admin/dashboard', '/admin/reports', '/admin/orders'],
  });
  const missing = lot.unitCost == null;
  const open = () => { setValue(lot.unitCost ?? ''); setReason(''); setOpened(true); };
  return (
    <Group gap={4} wrap="nowrap">
      {missing ? <Badge color="orange" variant="light">Sin costo</Badge> : <span>{q(lot.unitCost)}</span>}
      <Popover opened={opened} onChange={setOpened} position="bottom-start" withArrow shadow="md" trapFocus>
        <Popover.Target>
          <Tooltip label={missing ? 'Registrar costo' : 'Editar costo'}>
            <ActionIcon variant="subtle" size="sm" aria-label={missing ? 'Registrar costo' : 'Editar costo'} onClick={() => (opened ? setOpened(false) : open())}>
              <IconPencil size={14} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs" w={240}>
            <Text size="sm" fw={500}>Lote {lot.lotCode}</Text>
            <NumberInput label="Costo unitario (Q)" min={0} decimalScale={2} value={value} onChange={setValue} />
            {missing && <Text size="xs" c="dimmed">Las ventas y mermas de este lote hechas sin costo tomarán este valor en los reportes.</Text>}
            <TextInput label="Motivo (opcional)" placeholder="Ej. llegó la factura" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
            <Group justify="flex-end" gap="xs">
              <Button size="xs" variant="default" onClick={() => setOpened(false)}>Cancelar</Button>
              <Button size="xs" loading={save.isPending} disabled={value === '' || Number(value) < 0}
                onClick={() => save.mutate({ unitCost: Number(value), reason: reason.trim() || null }, { onSuccess: () => setOpened(false) })}>
                Guardar
              </Button>
            </Group>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}

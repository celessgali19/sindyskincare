import { useState } from 'react';
import { ActionIcon, Badge, Button, Group, Popover, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconPencil } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { dateOnly, toISODate } from '../lib/format';

/** "2026-11-26T00:00:00.000Z" → Date local del mismo día (sin desfase de zona). */
const toLocalDate = (v?: string | null) => (v ? dayjs(v.slice(0, 10)).toDate() : null);

/** Fecha de vencimiento de un lote con lápiz para corregirla. Rojo si ya venció. */
export function LotExpiry({ lot }: { lot: { id: number; lotCode: string; expiresAt: string | null } }) {
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState<Date | null>(toLocalDate(lot.expiresAt));
  const [reason, setReason] = useState('');
  const save = useAction((b: { expiresAt: string | null; reason: string | null }) => api.patch(`/admin/inventory/lots/${lot.id}`, b), {
    success: 'Vencimiento actualizado',
    invalidate: ['/admin/inventory', '/admin/products', '/admin/dashboard', '/admin/reports'],
  });
  const exp = lot.expiresAt?.slice(0, 10);
  const expired = !!exp && exp < dayjs().format('YYYY-MM-DD');
  const open = () => { setValue(toLocalDate(lot.expiresAt)); setReason(''); setOpened(true); };
  return (
    <Group gap={4} wrap="nowrap">
      {expired ? <Badge color="red">{dateOnly(lot.expiresAt)}</Badge> : <span>{dateOnly(lot.expiresAt)}</span>}
      <Popover opened={opened} onChange={setOpened} position="bottom-start" withArrow shadow="md" trapFocus>
        <Popover.Target>
          <Tooltip label="Editar vencimiento">
            <ActionIcon variant="subtle" size="sm" aria-label="Editar vencimiento" onClick={() => (opened ? setOpened(false) : open())}>
              <IconPencil size={14} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs" w={240}>
            <Text size="sm" fw={500}>Lote {lot.lotCode}</Text>
            <DateInput label="Vencimiento" clearable valueFormat="DD/MM/YYYY" placeholder="Sin vencimiento" value={value} onChange={setValue} popoverProps={{ withinPortal: false }} />
            <TextInput label="Motivo (opcional)" placeholder="Ej. fecha mal digitada" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
            <Group justify="flex-end" gap="xs">
              <Button size="xs" variant="default" onClick={() => setOpened(false)}>Cancelar</Button>
              <Button size="xs" loading={save.isPending}
                onClick={() => save.mutate({ expiresAt: toISODate(value), reason: reason.trim() || null }, { onSuccess: () => setOpened(false) })}>
                Guardar
              </Button>
            </Group>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}

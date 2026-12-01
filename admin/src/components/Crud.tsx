// Tabla + formulario genérico para catálogos simples (marcas, categorías, banners, menú...).
import { useState, type ReactNode } from 'react';
import { ActionIcon, Button, Group, Modal, NumberInput, Paper, Select, Stack, Switch, Table, Textarea, TextInput, Text, ScrollArea } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { endOfDay } from '../lib/format';
import { modals } from '@mantine/modals';
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { api } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { ImageField, PageHeader } from './ui';

type Row = Record<string, any> & { id: number };
export type Field =
  | { name: string; label: string; type: 'text' | 'textarea' | 'url'; required?: boolean; description?: string }
  | { name: string; label: string; type: 'number'; min?: number; max?: number; decimal?: boolean }
  | { name: string; label: string; type: 'switch' }
  | { name: string; label: string; type: 'datetime'; endOfDay?: boolean } // endOfDay: una fecha a las 00:00 pasa a las 23:59
  | { name: string; label: string; type: 'image' }
  | { name: string; label: string; type: 'password'; onlyNew?: boolean; description?: string }
  | { name: string; label: string; type: 'select'; options: { value: string; label: string }[]; numeric?: boolean; clearable?: boolean };

export interface Column { label: string; render: (r: Row) => ReactNode }

export function Crud({ title, description, endpoint, columns, fields, defaults = {}, canDelete = true, embedded, transformOut, deleteWarning }: {
  title: string; description?: string; endpoint: string; columns: Column[]; fields: Field[]; defaults?: Record<string, unknown>;
  canDelete?: boolean; embedded?: boolean; transformOut?: (v: Record<string, unknown>) => Record<string, unknown>; deleteWarning?: string;
}) {
  const { data = [], isLoading } = useApi<Row[]>(endpoint);
  const [editing, setEditing] = useState<Row | Record<string, unknown> | null>(null);
  const save = useAction(
    (v: Record<string, unknown>) => {
      const { id, ...rest } = v;
      const payload: Record<string, unknown> = {};
      for (const f of fields) {
        let val = rest[f.name];
        if (f.type === 'password' && !val) continue;
        if (val === '' && f.type !== 'text' && f.type !== 'textarea') val = null;
        payload[f.name] = val;
      }
      const body = transformOut ? transformOut(payload) : payload;
      return id ? api.patch(`${endpoint}/${id}`, body) : api.post(endpoint, body);
    },
    { success: 'Guardado', invalidate: [endpoint] },
  );
  const remove = useAction((id: number) => api.del(`${endpoint}/${id}`), { success: 'Eliminado', invalidate: [endpoint] });

  const set = (k: string, v: unknown) => setEditing((e) => ({ ...e!, [k]: v }));
  const body = (
    <>
      <ScrollArea>
        <Table striped highlightOnHover verticalSpacing="xs" miw={500}>
          <Table.Thead>
            <Table.Tr>
              {columns.map((c) => <Table.Th key={c.label}>{c.label}</Table.Th>)}
              <Table.Th w={90} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {data.map((r) => (
              <Table.Tr key={r.id}>
                {columns.map((c) => <Table.Td key={c.label}>{c.render(r)}</Table.Td>)}
                <Table.Td>
                  <Group gap={4} wrap="nowrap">
                    <ActionIcon variant="subtle" aria-label="Editar" onClick={() => setEditing(r)}><IconPencil size={16} /></ActionIcon>
                    {canDelete && (
                      <ActionIcon variant="subtle" color="red" aria-label="Eliminar" onClick={() => modals.openConfirmModal({ title: '¿Eliminar?', children: <Text size="sm">{deleteWarning ?? 'Esta acción no se puede deshacer.'}</Text>, confirmProps: { color: 'red' }, onConfirm: () => remove.mutate(r.id) })}>
                        <IconTrash size={16} />
                      </ActionIcon>
                    )}
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
            {!isLoading && !data.length && <Table.Tr><Table.Td colSpan={columns.length + 1}><Text c="dimmed" ta="center" py="md">Sin registros todavía</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <Modal opened={!!editing} onClose={() => setEditing(null)} title={editing && 'id' in editing ? `Editar` : `Agregar`} size="lg">
        {editing && (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(editing as Record<string, unknown>, { onSuccess: () => setEditing(null) }); }}>
            <Stack>
              {fields.map((f) => {
                const v = (editing as Record<string, any>)[f.name];
                switch (f.type) {
                  case 'switch': return <Switch key={f.name} label={f.label} checked={!!v} onChange={(e) => set(f.name, e.currentTarget.checked)} />;
                  case 'number': return <NumberInput key={f.name} label={f.label} value={v ?? ''} min={f.min} max={f.max} decimalScale={f.decimal ? 2 : 0} onChange={(x) => set(f.name, x === '' ? null : Number(x))} />;
                  case 'textarea': return <Textarea key={f.name} label={f.label} description={f.description} autosize minRows={3} maxRows={14} value={v ?? ''} required={f.required} onChange={(e) => set(f.name, e.currentTarget.value)} />;
                  case 'datetime': return <DateTimePicker key={f.name} label={f.label} clearable value={v ? new Date(v) : null} onChange={(d) => { const x = f.endOfDay ? endOfDay(d) : d; set(f.name, x ? x.toISOString() : null); }} valueFormat="DD/MM/YYYY HH:mm" />;
                  case 'image': return <ImageField key={f.name} label={f.label} value={v} onChange={(url) => set(f.name, url)} />;
                  case 'select': return <Select key={f.name} label={f.label} data={f.options} clearable={f.clearable} value={v == null ? null : String(v)} onChange={(x) => set(f.name, x == null ? null : f.numeric ? Number(x) : x)} />;
                  case 'password': return 'id' in editing && f.onlyNew ? null : <TextInput key={f.name} type="password" label={f.label} description={f.description} value={v ?? ''} onChange={(e) => set(f.name, e.currentTarget.value)} />;
                  default: return <TextInput key={f.name} label={f.label} description={f.description} required={f.required} value={v ?? ''} onChange={(e) => set(f.name, e.currentTarget.value)} />;
                }
              })}
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setEditing(null)}>Cancelar</Button>
                <Button type="submit" loading={save.isPending}>Guardar</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </>
  );
  const addBtn = <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing({ ...defaults })}>Agregar</Button>;
  return embedded ? (
    <Paper withBorder p="md" mb="lg">
      <Group justify="space-between" mb="sm"><div><Text fw={600}>{title}</Text>{description && <Text size="sm" c="dimmed">{description}</Text>}</div>{addBtn}</Group>
      {body}
    </Paper>
  ) : (
    <>
      <PageHeader title={title} description={description} actions={addBtn} />
      <Paper withBorder p="md" mb="lg">{body}</Paper>
    </>
  );
}

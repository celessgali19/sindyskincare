import type { ReactNode } from 'react';
import { Group, Title, Text, Stack, Badge, FileButton, Button, Image } from '@mantine/core';
import { IconUpload } from '@tabler/icons-react';
import { api } from '../lib/api';
import { fail } from '../lib/hooks';

/** Logo sin fondo (PNG transparente en public/marca). `size` escala la altura. */
export function Logo({ size = 18 }: { size?: number }) {
  const h = Math.round(size * 2.6);
  return (
    <img
      src={`${import.meta.env.BASE_URL}marca/logo-color.png`}
      alt="SindySkinCare"
      height={h}
      width={Math.round(h * 1.21)}
      style={{ display: 'block', height: h, width: 'auto' }}
    />
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-start" mb="md" wrap="wrap">
      <Stack gap={2}>
        <Title order={2}>{title}</Title>
        {description && <Text c="dimmed" size="sm">{description}</Text>}
      </Stack>
      {actions && <Group>{actions}</Group>}
    </Group>
  );
}

export const YesNo = ({ value, yes = 'Visible', no = 'Oculto' }: { value: boolean; yes?: string; no?: string }) => (
  <Badge variant="light" color={value ? 'green' : 'gray'}>{value ? yes : no}</Badge>
);

/** Sube una imagen suelta (banner, logo) y devuelve la URL. */
export function ImageField({ label, value, onChange }: { label: string; value?: string | null; onChange: (url: string) => void }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>{label}</Text>
      {value && <Image src={value} h={80} w="auto" fit="contain" radius="sm" />}
      <FileButton
        accept="image/png,image/jpeg,image/webp"
        onChange={async (f) => {
          if (!f) return;
          const fd = new FormData();
          fd.append('image', f);
          try {
            onChange((await api.post<{ url: string }>('/admin/site/upload', fd)).url);
          } catch (e) {
            fail(e);
          }
        }}
      >
        {(props) => <Button {...props} variant="default" size="xs" leftSection={<IconUpload size={14} />}>{value ? 'Cambiar imagen' : 'Subir imagen'}</Button>}
      </FileButton>
    </Stack>
  );
}

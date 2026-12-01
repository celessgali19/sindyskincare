import { useState } from 'react';
import { Button, Paper, PasswordInput, Stack, Title } from '@mantine/core';
import { api } from '../lib/api';
import { fail, ok } from '../lib/hooks';

export default function AccountPage() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  return (
    <Paper withBorder p="lg" maw={420}>
      <Stack>
        <Title order={3}>Cambiar contraseña</Title>
        <PasswordInput label="Contraseña actual" value={current} onChange={(e) => setCurrent(e.currentTarget.value)} />
        <PasswordInput label="Nueva contraseña" description="Mínimo 10 caracteres, con letras y números" value={next} onChange={(e) => setNext(e.currentTarget.value)} />
        <Button onClick={() => api.post('/auth/change-password', { current, next }).then(() => { ok('Contraseña actualizada'); setCurrent(''); setNext(''); }).catch(fail)}>Guardar</Button>
      </Stack>
    </Paper>
  );
}

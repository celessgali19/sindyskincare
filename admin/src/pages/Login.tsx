import { useState } from 'react';
import { Button, Center, Paper, PasswordInput, Stack, TextInput, Title, Alert, Text } from '@mantine/core';
import { Logo } from '../components/ui';
import { useAuth } from '../lib/auth';

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Center mih="100vh" px="md" bg="var(--ssc-fondo)">
      <Stack align="center" gap="lg" w="100%" maw={380}>
      <Logo size={30} />
      <Paper shadow="sm" p="xl" w="100%" style={{ border: '1px solid var(--ssc-rosa-medio)' }}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              await login(email, password);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Stack>
            <Stack gap={2}>
              <Title order={3}>Ingresar al panel</Title>
              <Text size="sm" c="dimmed">Administración de la tienda</Text>
            </Stack>
            {error && <Alert color="red">{error}</Alert>}
            <TextInput label="Correo" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
            <PasswordInput label="Contraseña" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
            <Button type="submit" loading={busy}>Ingresar</Button>
          </Stack>
        </form>
      </Paper>
      </Stack>
    </Center>
  );
}

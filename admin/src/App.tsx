import { AppShell, Burger, Group, NavLink, ScrollArea, Text, Menu, Avatar, UnstyledButton, Center, Loader } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { NavLink as RouterLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  IconLayoutDashboard, IconPackage, IconBuildingWarehouse, IconFileSpreadsheet, IconShoppingCart, IconDiscount2, IconTicket,
  IconTags, IconWorld, IconChartBar, IconUsers, IconLogout, IconKey, IconSettings,
} from '@tabler/icons-react';
import { useAuth } from './lib/auth';
import { Logo } from './components/ui';
import LoginPage from './pages/Login';
import DashboardPage from './pages/Dashboard';
import ProductsPage from './pages/Products';
import ProductEditPage from './pages/ProductEdit';
import InventoryPage from './pages/Inventory';
import ImportPage from './pages/Import';
import OrdersPage from './pages/Orders';
import OrderDetailPage from './pages/OrderDetail';
import OffersPage from './pages/Offers';
import { BrandsPage, CategoriesPage, CouponsPage, UsersPage } from './pages/Simple';
import SitePage from './pages/Site';
import SettingsPage from './pages/Settings';
import ReportsPage from './pages/Reports';
import AccountPage from './pages/Account';

const NAV = [
  { to: '/', label: 'Tablero', icon: IconLayoutDashboard },
  { to: '/productos', label: 'Productos', icon: IconPackage },
  { to: '/inventario', label: 'Inventario', icon: IconBuildingWarehouse },
  { to: '/carga-masiva', label: 'Carga desde Excel', icon: IconFileSpreadsheet },
  { to: '/pedidos', label: 'Pedidos', icon: IconShoppingCart },
  { to: '/ofertas', label: 'Ofertas', icon: IconDiscount2, admin: true },
  { to: '/cupones', label: 'Cupones', icon: IconTicket, admin: true },
  { to: '/catalogo', label: 'Marcas y categorías', icon: IconTags, admin: true },
  { to: '/sitio', label: 'Sitio web', icon: IconWorld, admin: true },
  { to: '/reportes', label: 'Reportes', icon: IconChartBar, admin: true },
  { to: '/configuracion', label: 'Configuración', icon: IconSettings, admin: true },
  { to: '/usuarios', label: 'Usuarios', icon: IconUsers, admin: true },
];

export default function App() {
  const { user, loading, logout, isAdmin } = useAuth();
  const [opened, { toggle, close }] = useDisclosure();
  const loc = useLocation();

  if (loading) return <Center h="100vh"><Loader /></Center>;
  if (!user) return <LoginPage />;

  return (
    <AppShell header={{ height: 60 }} navbar={{ width: 240, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md">
      <AppShell.Header style={{ borderBottomColor: 'var(--ssc-rosa-medio)' }}>
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <Logo />
            <Text size="xs" c="dimmed" tt="uppercase" fw={500} style={{ letterSpacing: '0.08em' }} visibleFrom="xs">Administración</Text>
          </Group>
          <Menu position="bottom-end">
            <Menu.Target>
              <UnstyledButton>
                <Group gap="xs">
                  <Avatar size="sm" color="brand" variant="filled">{user.name[0]}</Avatar>
                  <Text size="sm" visibleFrom="xs">{user.name}</Text>
                </Group>
              </UnstyledButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>{user.role === 'ADMIN' ? 'Administrador' : 'Operador'}</Menu.Label>
              <Menu.Item component={RouterLink} to="/cuenta" leftSection={<IconKey size={16} />}>Cambiar contraseña</Menu.Item>
              <Menu.Item color="red" leftSection={<IconLogout size={16} />} onClick={logout}>Cerrar sesión</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs" style={{ borderRightColor: 'var(--ssc-rosa-medio)' }}>
        <ScrollArea>
          {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
            <NavLink
              key={n.to}
              component={RouterLink}
              to={n.to}
              label={n.label}
              leftSection={<n.icon size={18} />}
              active={n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to)}
              onClick={close}
            />
          ))}
        </ScrollArea>
      </AppShell.Navbar>
      <AppShell.Main bg="var(--ssc-fondo)">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/productos" element={<ProductsPage />} />
          <Route path="/productos/:id" element={<ProductEditPage />} />
          <Route path="/inventario" element={<InventoryPage />} />
          <Route path="/carga-masiva" element={<ImportPage />} />
          <Route path="/pedidos" element={<OrdersPage />} />
          <Route path="/pedidos/:id" element={<OrderDetailPage />} />
          <Route path="/cuenta" element={<AccountPage />} />
          {isAdmin && (
            <>
              <Route path="/ofertas" element={<OffersPage />} />
              <Route path="/cupones" element={<CouponsPage />} />
              <Route path="/catalogo" element={<><BrandsPage /><CategoriesPage /></>} />
              <Route path="/sitio" element={<SitePage />} />
              <Route path="/reportes" element={<ReportsPage />} />
              <Route path="/configuracion" element={<SettingsPage />} />
              <Route path="/usuarios" element={<UsersPage />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell.Main>
    </AppShell>
  );
}

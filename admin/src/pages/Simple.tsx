import { Badge } from '@mantine/core';
import { Crud } from '../components/Crud';
import { YesNo } from '../components/ui';
import { useApi } from '../lib/hooks';
import { dateTime, q } from '../lib/format';

const ORIGIN = [{ value: 'WESTERN', label: 'Occidental' }, { value: 'KOREAN', label: 'Coreana' }, { value: 'OTHER', label: 'Otra' }];
const KIND = [{ value: 'PRODUCT_TYPE', label: 'Tipo de producto' }, { value: 'SKIN_NEED', label: 'Necesidad de la piel' }, { value: 'KITS', label: 'Kits' }];
const label = (list: { value: string; label: string }[], v: string) => list.find((x) => x.value === v)?.label ?? v;

export function BrandsPage() {
  return (
    <Crud
      title="Marcas"
      description="El nombre no se puede repetir, aunque cambien mayúsculas o tildes."
      endpoint="/admin/brands"
      defaults={{ origin: 'OTHER', visible: true, featured: false, sortOrder: 0 }}
      deleteWarning="Solo se puede eliminar si ningún producto la usa."
      columns={[
        { label: 'Nombre', render: (r) => r.name },
        { label: 'Origen', render: (r) => label(ORIGIN, r.origin) },
        { label: 'Productos', render: (r) => r._count?.products ?? 0 },
        { label: 'Destacada', render: (r) => (r.featured ? <Badge>Destacada</Badge> : '—') },
        { label: 'Estado', render: (r) => <YesNo value={r.visible} /> },
      ]}
      fields={[
        { name: 'name', label: 'Nombre', type: 'text', required: true },
        { name: 'origin', label: 'Origen', type: 'select', options: ORIGIN },
        { name: 'logoUrl', label: 'Logo', type: 'image' },
        { name: 'featured', label: 'Mostrar en marcas destacadas', type: 'switch' },
        { name: 'visible', label: 'Visible en la tienda', type: 'switch' },
        { name: 'sortOrder', label: 'Orden', type: 'number', min: 0 },
      ]}
    />
  );
}

export function CategoriesPage() {
  const { data: cats = [] } = useApi<{ id: number; name: string }[]>('/admin/categories');
  return (
    <Crud
      title="Categorías"
      description="La carga desde Excel solo acepta categorías que existan aquí."
      endpoint="/admin/categories"
      defaults={{ kind: 'PRODUCT_TYPE', visible: true, featured: false, sortOrder: 0 }}
      deleteWarning="Los productos de esta categoría quedarán sin ella."
      columns={[
        { label: 'Nombre', render: (r) => r.name },
        { label: 'Tipo', render: (r) => label(KIND, r.kind) },
        { label: 'Productos', render: (r) => r._count?.products ?? 0 },
        { label: 'Destacada', render: (r) => (r.featured ? <Badge>Destacada</Badge> : '—') },
        { label: 'Estado', render: (r) => <YesNo value={r.visible} /> },
      ]}
      fields={[
        { name: 'name', label: 'Nombre', type: 'text', required: true },
        { name: 'kind', label: 'Tipo', type: 'select', options: KIND },
        { name: 'parentId', label: 'Categoría padre (opcional)', type: 'select', numeric: true, clearable: true, options: cats.map((c) => ({ value: String(c.id), label: c.name })) },
        { name: 'description', label: 'Descripción', type: 'textarea' },
        { name: 'imageUrl', label: 'Imagen', type: 'image' },
        { name: 'featured', label: 'Mostrar en la portada', type: 'switch' },
        { name: 'visible', label: 'Visible en la tienda', type: 'switch' },
        { name: 'sortOrder', label: 'Orden', type: 'number', min: 0 },
      ]}
    />
  );
}

export function CouponsPage() {
  return (
    <Crud
      title="Cupones"
      description="Activa “Mostrar en la tienda” para anunciarlo como cupón vigente."
      endpoint="/admin/coupons"
      defaults={{ type: 'PERCENT', active: true, showOnSite: false }}
      columns={[
        { label: 'Código', render: (r) => <b>{r.code}</b> },
        { label: 'Descuento', render: (r) => (r.type === 'PERCENT' ? `${Number(r.value)}%` : q(r.value)) },
        { label: 'Usos', render: (r) => `${r.usesCount}${r.maxUses ? ` / ${r.maxUses}` : ''}` },
        { label: 'Vigencia', render: (r) => `${dateTime(r.startsAt)} → ${dateTime(r.endsAt)}` },
        { label: 'Estado', render: (r) => <YesNo value={r.active} yes="Activo" no="Inactivo" /> },
        { label: 'En tienda', render: (r) => (r.showOnSite ? <Badge color="brand">Vigente en tienda</Badge> : '—') },
      ]}
      fields={[
        { name: 'code', label: 'Código', type: 'text', required: true, description: 'Letras y números, sin espacios. Se guarda en mayúsculas.' },
        { name: 'description', label: 'Descripción', type: 'text' },
        { name: 'type', label: 'Tipo', type: 'select', options: [{ value: 'PERCENT', label: 'Porcentaje' }, { value: 'FIXED_AMOUNT', label: 'Monto fijo (Q)' }] },
        { name: 'value', label: 'Valor', type: 'number', min: 0, decimal: true },
        { name: 'minSubtotal', label: 'Compra mínima (Q)', type: 'number', min: 0, decimal: true },
        { name: 'maxUses', label: 'Usos totales máximos', type: 'number', min: 1 },
        { name: 'maxUsesPerCustomer', label: 'Usos por cliente', type: 'number', min: 1 },
        { name: 'startsAt', label: 'Desde', type: 'datetime' },
        { name: 'endsAt', label: 'Hasta', type: 'datetime', endOfDay: true },
        { name: 'active', label: 'Activo', type: 'switch' },
        { name: 'showOnSite', label: 'Mostrar en la tienda como cupón vigente', type: 'switch' },
      ]}
    />
  );
}

export function UsersPage() {
  return (
    <Crud
      title="Usuarios del panel"
      description="El operador maneja inventario y pedidos, pero no ve costos, ganancias ni reportes."
      endpoint="/admin/users"
      canDelete={false}
      defaults={{ role: 'OPERATOR', active: true }}
      columns={[
        { label: 'Nombre', render: (r) => r.name },
        { label: 'Correo', render: (r) => r.email },
        { label: 'Rol', render: (r) => (r.role === 'ADMIN' ? 'Administrador' : 'Operador') },
        { label: 'Último ingreso', render: (r) => dateTime(r.lastLoginAt) },
        { label: 'Estado', render: (r) => <YesNo value={r.active} yes="Activo" no="Inactivo" /> },
      ]}
      fields={[
        { name: 'name', label: 'Nombre', type: 'text', required: true },
        { name: 'email', label: 'Correo', type: 'text', required: true },
        { name: 'role', label: 'Rol', type: 'select', options: [{ value: 'ADMIN', label: 'Administrador' }, { value: 'OPERATOR', label: 'Operador' }] },
        { name: 'password', label: 'Contraseña', type: 'password', description: 'Mínimo 10 caracteres con letras y números. Déjala vacía para no cambiarla.' },
        { name: 'active', label: 'Activo', type: 'switch' },
      ]}
      transformOut={(v) => v}
    />
  );
}

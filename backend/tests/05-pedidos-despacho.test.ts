// Ciclo del pedido en el panel: pago, despacho por lotes (FEFO o elegido), entrega,
// cancelación y devoluciones.
import { beforeAll, describe, expect, it } from 'vitest';
import { available, createProduct, day, login, manualOrder, onHand, prisma, receive, resetDb, storeOrder, type Panel } from './helpers';

let admin: Panel;

beforeAll(async () => {
  await resetDb();
  admin = await login();
});

async function product(name: string, price = 100) {
  return (await createProduct(admin, { name, variants: [{ presentation: '50 ml', price }] })).variants[0].id;
}

describe('Pago', () => {
  it('Pendiente de pago → Pagado; no se despacha sin pago', async () => {
    const v = await product('Pago Producto');
    await receive(admin, v, 5);
    const o = (await storeOrder([{ variantId: v, quantity: 1 }])).body;
    const order = await prisma.order.findUniqueOrThrow({ where: { number: o.number } });
    expect((await admin.post(`/api/admin/orders/${order.id}/dispatch`, {})).status).toBe(400);
    expect((await admin.post(`/api/admin/orders/${order.id}/mark-paid`)).status).toBe(200);
    expect((await admin.post(`/api/admin/orders/${order.id}/mark-paid`)).status).toBe(400);
  });

  it('el tablero cuenta los pedidos de la tienda que esperan pago', async () => {
    const v = await product('Tablero Pago');
    await receive(admin, v, 5);
    const before = (await admin.get('/api/admin/dashboard')).body.pendingPayments;
    await storeOrder([{ variantId: v, quantity: 1 }]);
    const after = (await admin.get('/api/admin/dashboard')).body.pendingPayments;
    expect(after).toBe(before + 1);
  });
});

describe('Despacho por lotes', () => {
  it('sin elegir lote, sale del que vence antes (FEFO) y guarda el costo real', async () => {
    const v = await product('FEFO');
    await receive(admin, v, 5, { lotCode: 'TARDE', expiresAt: day(400), unitCost: 60 });
    await receive(admin, v, 2, { lotCode: 'PRONTO', expiresAt: day(90), unitCost: 50 });
    await receive(admin, v, 5, { lotCode: 'SINFECHA', unitCost: 70 });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 4 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const d = await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect(d.body.status).toBe('DISPATCHED');
    const allocs = await prisma.orderItemLot.findMany({ where: { orderItem: { orderId: o.body.id } }, include: { lot: true }, orderBy: { id: 'asc' } });
    expect(allocs.map((a) => [a.lot.lotCode, a.quantity, Number(a.unitCost)])).toEqual([['PRONTO', 2, 50], ['TARDE', 2, 60]]);
    expect(await onHand(v)).toBe(8);
  });

  it('el administrador puede elegir el lote', async () => {
    const v = await product('Lote Elegido');
    await receive(admin, v, 5, { lotCode: 'A', expiresAt: day(100) });
    const b = await receive(admin, v, 5, { lotCode: 'B', expiresAt: day(300) });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const itemId = o.body.items[0].id;
    expect((await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, { allocations: [{ orderItemId: itemId, lotId: b.id, quantity: 3 }] })).status).toBe(200);
    expect((await prisma.inventoryLot.findUniqueOrThrow({ where: { id: b.id } })).quantityOnHand).toBe(2);
  });

  it('si el lote elegido no alcanza, completa con el siguiente que vence antes', async () => {
    const v = await product('Lote Parcial');
    const a = await receive(admin, v, 1, { lotCode: 'A', expiresAt: day(300) });
    await receive(admin, v, 5, { lotCode: 'B', expiresAt: day(100) });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, { allocations: [{ orderItemId: o.body.items[0].id, lotId: a.id, quantity: 3 }] });
    const allocs = await prisma.orderItemLot.findMany({ where: { orderItem: { orderId: o.body.id } }, include: { lot: true } });
    expect(allocs.map((x) => [x.lot.lotCode, x.quantity]).sort()).toEqual([['A', 1], ['B', 2]]);
  });

  it('un lote de otra presentación se ignora', async () => {
    const v = await product('Lote Ajeno');
    const other = await product('Otro Producto');
    const foreign = await receive(admin, other, 5);
    await receive(admin, v, 5);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 2 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, { allocations: [{ orderItemId: o.body.items[0].id, lotId: foreign.id, quantity: 2 }] });
    expect(await onHand(other)).toBe(5);
    expect(await onHand(v)).toBe(3);
  });

  it('no despacha dos veces el mismo pedido', async () => {
    const v = await product('Doble Despacho');
    await receive(admin, v, 5);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const rs = await Promise.all([1, 2].map(() => admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {})));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(await onHand(v)).toBe(4);
  });

  it('el detalle del pedido pagado ofrece los lotes para elegir', async () => {
    const v = await product('Opciones de Lote');
    await receive(admin, v, 2, { lotCode: 'OP1', expiresAt: day(50) });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    const d = await admin.get(`/api/admin/orders/${o.body.id}`);
    expect(d.body.lotOptions[o.body.items[0].id].map((l: { lotCode: string }) => l.lotCode)).toEqual(['OP1']);
  });

  it('Despachado → Entregado', async () => {
    const v = await product('Entrega');
    await receive(admin, v, 2);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    expect((await admin.post(`/api/admin/orders/${o.body.id}/deliver`)).status).toBe(400);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect((await admin.post(`/api/admin/orders/${o.body.id}/deliver`)).status).toBe(200);
  });

  it('el movimiento de despacho queda en el historial con el número de pedido', async () => {
    const mv = await admin.get('/api/admin/inventory/movements?type=DISPATCH');
    expect(mv.body.items[0].order.number).toMatch(/^SSC-/);
    expect(mv.body.items[0].quantity).toBeLessThan(0);
  });
});

describe('Cancelaciones y devoluciones', () => {
  it('cancelar libera el stock apartado y exige motivo', async () => {
    const v = await product('Cancelar');
    await receive(admin, v, 3);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 3 }]);
    expect(await available(v)).toBe(0);
    expect((await admin.post(`/api/admin/orders/${o.body.id}/cancel`, { reason: '' })).status).toBe(400);
    expect((await admin.post(`/api/admin/orders/${o.body.id}/cancel`, { reason: 'Cliente desistió' })).status).toBe(200);
    expect(await available(v)).toBe(3);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: o.body.id } });
    expect(order.status).toBe('CANCELLED');
    expect(order.notes).toContain('Cliente desistió');
  });

  it('un pedido despachado no se cancela', async () => {
    const v = await product('No Cancelar');
    await receive(admin, v, 3);
    const o = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect((await admin.post(`/api/admin/orders/${o.body.id}/cancel`, { reason: 'Tarde' })).status).toBe(400);
  });

  it('devolución de cliente: regresa la unidad al lote del que salió', async () => {
    const v = await product('Devolución');
    const lot = await receive(admin, v, 3, { lotCode: 'DEV' });
    const o = await manualOrder(admin, [{ variantId: v, quantity: 2 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect(await onHand(v)).toBe(1);
    const r = await admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'CUSTOMER_RETURN', quantity: 1, reason: `Devolución pedido ${o.body.number}` });
    expect(r.status).toBe(201);
    expect(await onHand(v)).toBe(2);
  });

  it('no se puede devolver a un lote más de lo que salió de él en pedidos', async () => {
    const v = await product('Devolución Excesiva');
    const lot = await receive(admin, v, 5);
    const ret = (quantity: number) => admin.post('/api/admin/inventory/adjustments', { lotId: lot.id, type: 'CUSTOMER_RETURN', quantity, reason: 'Devolución de cliente' });
    expect((await ret(1)).status).toBe(400); // aún no se ha vendido nada de este lote
    const o = await manualOrder(admin, [{ variantId: v, quantity: 2 }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    expect((await ret(3)).status).toBe(400);
    expect((await ret(2)).status).toBe(201);
    expect((await ret(1)).status).toBe(400); // ya se devolvieron las 2
  });

  async function dispatched(v: number, quantity: number) {
    const o = await manualOrder(admin, [{ variantId: v, quantity }]);
    await admin.post(`/api/admin/orders/${o.body.id}/mark-paid`);
    await admin.post(`/api/admin/orders/${o.body.id}/dispatch`, {});
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.body.id } });
    return { id: o.body.id as number, itemId: item.id };
  }
  const devolver = (orderId: number, orderItemId: number, quantity: number, restock = true, reason = 'Cliente no quedó conforme') =>
    admin.post(`/api/admin/orders/${orderId}/returns`, { items: [{ orderItemId, quantity }], restock, reason });

  it('devolución desde el pedido: regresa la unidad al lote del que salió y queda en el pedido', async () => {
    const v = await product('Devolución Pedido');
    await receive(admin, v, 4, { lotCode: 'DP-1' });
    const o = await dispatched(v, 3);
    expect(await onHand(v)).toBe(1);
    const r = await devolver(o.id, o.itemId, 2);
    expect(r.status).toBe(201);
    expect(await onHand(v)).toBe(3);
    const detail = (await admin.get(`/api/admin/orders/${o.id}`)).body;
    expect(detail.returns).toHaveLength(1);
    expect(detail.returns[0]).toMatchObject({ quantity: 2, restock: true });
    const mv = await prisma.stockMovement.findFirstOrThrow({ where: { orderId: o.id, type: 'CUSTOMER_RETURN' } });
    expect(mv.quantity).toBe(2);
  });

  it('no se devuelve más de lo vendido, ni en un pedido sin despachar, y exige motivo', async () => {
    const v = await product('Devolución Límite');
    await receive(admin, v, 5);
    const o = await dispatched(v, 2);
    expect((await devolver(o.id, o.itemId, 1, true, '')).status).toBe(400);
    expect((await devolver(o.id, o.itemId, 3)).status).toBe(400);
    expect((await devolver(o.id, o.itemId, 2)).status).toBe(201);
    expect((await devolver(o.id, o.itemId, 1)).status).toBe(400);
    const pend = await manualOrder(admin, [{ variantId: v, quantity: 1 }]);
    const pendItem = await prisma.orderItem.findFirstOrThrow({ where: { orderId: pend.body.id } });
    expect((await devolver(pend.body.id, pendItem.id, 1)).status).toBe(400);
  });

  it('producto dañado: se registra la devolución sin regresarlo al inventario', async () => {
    const v = await product('Devolución Dañado');
    await receive(admin, v, 3);
    const o = await dispatched(v, 1);
    expect((await devolver(o.id, o.itemId, 1, false, 'Llegó roto')).status).toBe(201);
    expect(await onHand(v)).toBe(2);
  });

  it('dos devoluciones simultáneas no devuelven de más', async () => {
    const v = await product('Devolución Simultánea');
    await receive(admin, v, 3);
    const o = await dispatched(v, 1);
    const rs = await Promise.all([devolver(o.id, o.itemId, 1), devolver(o.id, o.itemId, 1)]);
    expect(rs.map((x) => x.status).sort()).toEqual([201, 400]);
    expect(await onHand(v)).toBe(3);
  });

  it('un kit no recibe inventario propio', async () => {
    const comp = await product('Componente Entrada');
    const kit = (await createProduct(admin, { name: 'Kit Entrada', isKit: true, variants: [{ presentation: 'Kit', price: 10 }] })).variants[0].id;
    await admin.put(`/api/admin/products/variants/${kit}/kit`, { components: [{ variantId: comp, quantity: 1 }] });
    expect((await admin.post('/api/admin/inventory/entries', { variantId: kit, quantity: 1, unitCost: 1 })).status).toBe(400);
  });
});

describe('Pedidos manuales (ventas por WhatsApp)', () => {
  it('se pueden registrar con recoger en tienda (sin cobro de envío)', async () => {
    const v = await product('Manual Recoge', 50);
    await receive(admin, v, 2);
    const r = await manualOrder(admin, [{ variantId: v, quantity: 1 }], { pickup: true });
    expect(r.status).toBe(201);
    expect(Number(r.body.shippingTotal)).toBe(0);
  });

  it('el correo es opcional (se identifica al cliente por su teléfono)', async () => {
    const v = await product('Manual Sin Correo', 50);
    await receive(admin, v, 2);
    const r = await admin.post('/api/admin/orders', { customerName: 'Pedro Gómez', customerPhone: '5555 9999', pickup: true, items: [{ variantId: v, quantity: 1 }] });
    expect(r.status).toBe(201);
    expect(r.body.customerEmail).toBe('55559999@sin-correo.sindyskincare');
  });

  it('no aceptan más unidades de las disponibles', async () => {
    const v = await product('Manual Sin Stock');
    await receive(admin, v, 1);
    expect((await manualOrder(admin, [{ variantId: v, quantity: 2 }])).status).toBe(400);
  });

  it('varios pedidos simultáneos no venden la misma última unidad', async () => {
    for (let k = 0; k < 5; k++) {
      const v = await product(`Carrera ${k}`);
      await receive(admin, v, 1);
      const rs = await Promise.all([1, 2, 3].map(() => manualOrder(admin, [{ variantId: v, quantity: 1 }])));
      expect(rs.filter((r) => r.status === 201).length).toBe(1);
    }
  });
});

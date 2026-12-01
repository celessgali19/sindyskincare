import { Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from './lib/api';
import type { Maintenance as M } from './lib/types';
import Layout from './components/Layout';
import Home from './pages/Home';
import Catalog from './pages/Catalog';
import { BrandsPage, CategoriesPage } from './pages/Directory';
import Product from './pages/Product';
import Cart from './pages/Cart';
import Checkout, { OrderDone } from './pages/Checkout';
import { InfoPage, Maintenance, NotFound, ValidatePayment } from './pages/Info';

export default function App() {
  const { data: m, isLoading } = useQuery({ queryKey: ['maintenance'], queryFn: () => api.get<M>('/maintenance'), staleTime: 60_000, retry: 1 });
  if (isLoading) return null;
  if (m?.active && !m.preview) return <Maintenance m={m} />;
  return (
    <Routes>
      <Route element={<Layout preview={m?.active && m.preview} />}>
        <Route index element={<Home />} />
        <Route path="tienda" element={<Catalog mode="all" />} />
        <Route path="productos" element={<Catalog mode="all" />} />
        <Route path="categoria/:slug" element={<Catalog mode="category" />} />
        <Route path="marca/:slug" element={<Catalog mode="brand" />} />
        <Route path="ofertas" element={<Catalog mode="offers" />} />
        <Route path="kits" element={<Catalog mode="kits" />} />
        <Route path="novedades" element={<Catalog mode="new" />} />
        <Route path="buscar" element={<Catalog mode="search" />} />
        <Route path="categorias" element={<CategoriesPage />} />
        <Route path="necesidades" element={<CategoriesPage onlyNeeds />} />
        <Route path="marcas" element={<BrandsPage />} />
        <Route path="producto/:slug" element={<Product />} />
        <Route path="carrito" element={<Cart />} />
        <Route path="finalizar" element={<Checkout />} />
        <Route path="pedido/:number" element={<OrderDone />} />
        <Route path="pagina/:slug" element={<InfoPage />} />
        <Route path="validar-compra" element={<ValidatePayment />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

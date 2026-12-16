import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { ErrorBoundary, Loading } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Shops from './pages/Shops.jsx';
import ShopLayout, { Dashboard, MorePage, SubscriptionPage } from './pages/ShopLayout.jsx';
import Assistant from './pages/Assistant.jsx';
import Products, { Inventory } from './pages/Products.jsx';
import Customers from './pages/Customers.jsx';
import { Orders, OrderDetail } from './pages/Orders.jsx';
import Finance from './pages/Finance.jsx';
import Storefront from './pages/Storefront.jsx';
import StorefrontSettings from './pages/StorefrontSettings.jsx';

function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/s/:slug" element={<Storefront />} />
      <Route path="/shops" element={<RequireAuth><Shops /></RequireAuth>} />
      <Route path="/shops/:shopId" element={<RequireAuth><ShopLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="products" element={<Products />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="customers" element={<Customers />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/:orderId" element={<OrderDetail />} />
        <Route path="finance" element={<Finance />} />
        <Route path="subscription" element={<SubscriptionPage />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="storefront-settings" element={<StorefrontSettings />} />
        <Route path="more" element={<MorePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/shops" replace />} />
    </Routes>
    </ErrorBoundary>
  );
}

import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { ErrorBoundary, Loading } from './components/ui.jsx';
import Login, { ForgotPassword, Register, ResetPassword, VerifyEmail } from './pages/Login.jsx';
import Account from './pages/Account.jsx';
import Members, { AcceptInvite } from './pages/Members.jsx';
import PlatformLayout, {
  PlatformAudit, PlatformCatalog, PlatformInvoices, PlatformMfa,
  PlatformOverview, PlatformPlans, PlatformShops, PlatformSubscriptions,
} from './pages/Platform.jsx';
import Shops from './pages/Shops.jsx';
import ShopLayout, { Dashboard, MorePage, SubscriptionPage } from './pages/ShopLayout.jsx';
import Assistant from './pages/Assistant.jsx';
import Products, { Inventory } from './pages/Products.jsx';
import Customers from './pages/Customers.jsx';
import { Orders, OrderDetail } from './pages/Orders.jsx';
import Finance from './pages/Finance.jsx';
import Storefront from './pages/Storefront.jsx';
import StorefrontSettings from './pages/StorefrontSettings.jsx';
import Marketplace from './pages/Marketplace.jsx';
import Promotions from './pages/Promotions.jsx';

function ShopsOrMarketplace() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  return user ? <Shops /> : <Marketplace />;
}

function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) {
    // Keep the intended destination so login returns here.
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return children;
}

export default function App() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
      <Route path="/s/:slug" element={<Storefront />} />
      <Route path="/shops" element={<ShopsOrMarketplace />} />
      <Route path="/marketplace" element={<Marketplace />} />
      <Route path="/platform" element={<RequireAuth><PlatformLayout /></RequireAuth>}>
        <Route index element={<PlatformOverview />} />
        <Route path="shops" element={<PlatformShops />} />
        <Route path="catalog" element={<PlatformCatalog />} />
        <Route path="plans" element={<PlatformPlans />} />
        <Route path="subscriptions" element={<PlatformSubscriptions />} />
        <Route path="invoices" element={<PlatformInvoices />} />
        <Route path="audit" element={<PlatformAudit />} />
        <Route path="mfa" element={<PlatformMfa />} />
      </Route>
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
        <Route path="members" element={<Members />} />
        <Route path="promotions" element={<Promotions />} />
        <Route path="storefront-settings" element={<StorefrontSettings />} />
        <Route path="more" element={<MorePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/shops" replace />} />
    </Routes>
    </ErrorBoundary>
  );
}

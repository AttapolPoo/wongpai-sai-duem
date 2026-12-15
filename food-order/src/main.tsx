import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router';
import './styles.css';
import { Home } from './pages/Home.tsx';
import { MenuPage } from './pages/Menu.tsx';
import { CartPage } from './pages/Cart.tsx';
import { OrderPage } from './pages/Order.tsx';
import { KitchenPage } from './pages/Kitchen.tsx';
import { AdminPage } from './pages/Admin.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/s/:code" element={<MenuPage />} />
        <Route path="/s/:code/cart" element={<CartPage />} />
        <Route path="/o/:id" element={<OrderPage />} />
        <Route path="/kitchen" element={<KitchenPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);

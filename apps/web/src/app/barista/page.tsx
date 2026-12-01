'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Coffee,
  ChefHat,
  Package,
  RefreshCw,
  CheckCircle,
  ArrowLeft,
  LogOut,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api, Product } from '../../services/api';
import { BaristaLoginForm } from '../../components/barista/BaristaLoginForm';
import { BaristaOrdersTab, STATUS_META } from '../../components/barista/BaristaOrdersTab';
import {
  BaristaInventoryTab,
  IngredientItem,
  INITIAL_MAX_STOCK,
} from '../../components/barista/BaristaInventoryTab';

export default function BaristaPage() {
  const { user, token, login, logout, isAuthenticated } = useAuth();
  const isStaff = isAuthenticated && ['BARISTA', 'MANAGER', 'ADMIN'].includes(user?.role || '');

  const [activeTab, setActiveTab] = useState<'orders' | 'inventory'>('orders');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [orders, setOrders] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<IngredientItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  async function fetchData() {
    if (!isStaff) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [ordersData, ingredientsData, productsData] = await Promise.all([
        api.getAllOrders(statusFilter, token || undefined),
        api.getIngredients(),
        api.getProducts(),
      ]);
      setOrders(Array.isArray(ordersData) ? ordersData : []);
      setIngredients(Array.isArray(ingredientsData) ? ingredientsData : []);
      setProducts(Array.isArray(productsData) ? productsData : []);
    } catch (err: any) {
      setError(err.message || 'Không thể tải dữ liệu quầy Barista');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isStaff) {
      return;
    }
    fetchData();
    const timer = setInterval(() => {
      fetchData();
    }, 15000);
    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStaff, statusFilter, token]);

  const handleChangeStatus = async (orderId: string, newStatus: string) => {
    setBusyOrderId(orderId);
    setError(null);
    try {
      await api.updateOrderStatus(orderId, newStatus, token || undefined);
      const label = STATUS_META[newStatus]?.label || newStatus;
      showToast(`Đã cập nhật trạng thái đơn sang ${label}`);
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể cập nhật trạng thái đơn hàng');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setBusyOrderId(orderId);
    setError(null);
    try {
      await api.cancelOrder(orderId, token || undefined);
      showToast('Đã hủy đơn hàng và hoàn lại định lượng nguyên liệu vào kho');
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể hủy đơn hàng');
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!isStaff) {
    return (
      <BaristaLoginForm
        isAuthenticated={isAuthenticated}
        userEmail={user?.email}
        onLogout={logout}
        onLoginSuccess={login}
      />
    );
  }

  let lowStockCount = 0;
  for (const ing of ingredients) {
    const baseMax = INITIAL_MAX_STOCK[ing.id] || 100;
    if (ing.stockQuantity <= baseMax * 0.2) {
      lowStockCount += 1;
    }
  }

  const ordersTabClass =
    activeTab === 'orders'
      ? 'bg-amber-800 text-white shadow'
      : 'text-stone-600 hover:bg-stone-100';
  const inventoryTabClass =
    activeTab === 'inventory'
      ? 'bg-amber-800 text-white shadow'
      : 'text-stone-600 hover:bg-stone-100';

  return (
    <div className="min-h-screen bg-stone-100 pb-12">
      {/* Top Bar */}
      <header className="bg-amber-950 text-white shadow-md sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-amber-800 flex items-center justify-center">
              <ChefHat className="w-5 h-5 text-amber-200" />
            </div>
            <div>
              <h1 className="font-bold text-base leading-tight">BrewLite Barista KDS</h1>
              <p className="text-[11px] text-amber-200/90">
                {user?.fullName} ({user?.role})
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={fetchData}
              disabled={loading}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Menu</span>
            </Link>
            <button
              onClick={logout}
              className="p-2 rounded-xl bg-white/10 hover:bg-red-600/80 transition-colors"
              title="Đăng xuất"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5 space-y-5">
        {toast && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-semibold flex items-center space-x-2 shadow-sm">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs font-semibold flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Primary Tabs */}
        <div className="flex space-x-2 bg-white p-1.5 rounded-2xl shadow-sm border border-stone-200">
          <button
            onClick={() => setActiveTab('orders')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition-colors ${ordersTabClass}`}
          >
            <Coffee className="w-4 h-4" />
            <span>Quản lý đơn hàng ({orders.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition-colors ${inventoryTabClass}`}
          >
            <Package className="w-4 h-4" />
            <span>
              Kho nguyên liệu ({ingredients.length})
              {lowStockCount > 0 ? ` • ${lowStockCount} sắp hết` : ''}
            </span>
          </button>
        </div>

        {activeTab === 'orders' && (
          <BaristaOrdersTab
            orders={orders}
            statusFilter={statusFilter}
            loading={loading}
            busyOrderId={busyOrderId}
            onSelectFilter={setStatusFilter}
            onChangeStatus={handleChangeStatus}
            onCancelOrder={handleCancelOrder}
          />
        )}

        {activeTab === 'inventory' && (
          <BaristaInventoryTab ingredients={ingredients} products={products} />
        )}
      </main>
    </div>
  );
}

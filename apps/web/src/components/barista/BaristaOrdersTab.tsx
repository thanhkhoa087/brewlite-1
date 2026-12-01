'use client';

import React from 'react';
import { Clock, Sparkles, XCircle } from 'lucide-react';
import { formatVnd } from '../../utils/pricing.mjs';

export const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ thanh toán', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  PAID: { label: 'Đã thanh toán', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  PREPARING: { label: 'Đang pha chế', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  COMPLETED: { label: 'Hoàn thành', cls: 'bg-stone-200 text-stone-800 border-stone-300' },
  CANCELLED: { label: 'Đã hủy', cls: 'bg-red-100 text-red-700 border-red-200' },
};

const NEXT_ACTION: Record<string, { nextStatus: string; label: string; btnCls: string }> = {
  PENDING: {
    nextStatus: 'PAID',
    label: 'Xác nhận đã thu tiền',
    btnCls: 'bg-emerald-700 hover:bg-emerald-800 text-white',
  },
  PAID: {
    nextStatus: 'PREPARING',
    label: 'Bắt đầu pha chế',
    btnCls: 'bg-blue-700 hover:bg-blue-800 text-white',
  },
  PREPARING: {
    nextStatus: 'COMPLETED',
    label: 'Hoàn thành món',
    btnCls: 'bg-amber-800 hover:bg-amber-900 text-white',
  },
};

const FILTER_TABS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'PENDING', label: 'Chờ thanh toán' },
  { key: 'PAID', label: 'Đã thanh toán' },
  { key: 'PREPARING', label: 'Đang pha chế' },
  { key: 'COMPLETED', label: 'Hoàn thành' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

interface BaristaOrdersTabProps {
  orders: any[];
  statusFilter: string;
  loading: boolean;
  busyOrderId: string | null;
  onSelectFilter: (status: string) => void;
  onChangeStatus: (orderId: string, newStatus: string) => void;
  onCancelOrder: (orderId: string) => void;
}

export function BaristaOrdersTab({
  orders,
  statusFilter,
  loading,
  busyOrderId,
  onSelectFilter,
  onChangeStatus,
  onCancelOrder,
}: BaristaOrdersTabProps) {
  const counts: Record<string, number> = {
    ALL: orders.length,
    PENDING: 0,
    PAID: 0,
    PREPARING: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };

  for (const order of orders) {
    if (counts[order.status] !== undefined) {
      counts[order.status] += 1;
    }
  }

  return (
    <div className="space-y-4">
      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {FILTER_TABS.map((tab) => {
          const isActive = statusFilter === tab.key;
          const tabStyle = isActive
            ? 'bg-stone-900 text-white border-stone-900'
            : 'bg-white text-stone-600 border-stone-200 hover:border-amber-800';
          const countLabel =
            statusFilter === 'ALL' && tab.key !== 'ALL' ? ` (${counts[tab.key]})` : '';

          return (
            <button
              key={tab.key}
              onClick={() => onSelectFilter(tab.key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${tabStyle}`}
            >
              {tab.label}
              {countLabel}
            </button>
          );
        })}
      </div>

      {/* Loading State */}
      {loading && orders.length === 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bg-white rounded-2xl border border-stone-200" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && orders.length === 0 && (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center space-y-2">
          <Sparkles className="w-10 h-10 text-stone-300 mx-auto" />
          <p className="text-sm font-bold text-stone-700">Chưa có đơn hàng nào ở trạng thái này</p>
          <p className="text-xs text-stone-400">
            Các đơn hàng mới từ khách sẽ tự động xuất hiện tại đây.
          </p>
        </div>
      )}

      {/* Order Cards */}
      {orders.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orders.map((order) => {
            const meta = STATUS_META[order.status] || {
              label: order.status,
              cls: 'bg-stone-100 text-stone-700 border-stone-200',
            };
            const next = NEXT_ACTION[order.status];
            const canCancel = ['PENDING', 'PAID', 'PREPARING'].includes(order.status);
            const isBusy = busyOrderId === order.id;

            return (
              <div
                key={order.id}
                className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden flex flex-col"
              >
                <div className="p-4 border-b border-stone-100 flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-sm text-stone-900">
                        #{order.orderCode || order.id}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${meta.cls}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-1 flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>
                        {order.createdAt
                          ? new Date(order.createdAt).toLocaleString('vi-VN')
                          : 'Vừa tạo'}
                      </span>
                      {order.user?.fullName && <span>• Khách: {order.user.fullName}</span>}
                    </p>
                  </div>
                  <span className="font-bold text-sm text-amber-900 shrink-0">
                    {formatVnd(order.totalAmount || 0)}
                  </span>
                </div>

                <div className="p-4 flex-1 space-y-2 text-xs">
                  {order.items?.map((item: any, idx: number) => {
                    const itemName = item.product?.name || item.name || item.productId;
                    const toppingText =
                      Array.isArray(item.toppings) && item.toppings.length > 0
                        ? ` • Topping: ${item.toppings.join(', ')}`
                        : '';
                    const lineTotal = item.itemTotal || item.unitPrice * item.quantity;

                    return (
                      <div
                        key={idx}
                        className="flex justify-between items-start py-1 border-b border-stone-100 last:border-0 gap-2"
                      >
                        <div>
                          <p className="font-semibold text-stone-800">
                            {item.quantity}x {itemName} (Size {item.size})
                          </p>
                          <p className="text-[11px] text-stone-500">
                            Đường {item.sweetLevel ?? 100}% • Đá {item.iceLevel ?? 100}%
                            {toppingText}
                          </p>
                        </div>
                        <span className="font-semibold text-stone-700 shrink-0">
                          {formatVnd(lineTotal)}
                        </span>
                      </div>
                    );
                  })}
                  {order.note && (
                    <div className="p-2 bg-amber-50/80 border border-amber-200/70 rounded-xl text-[11px] text-amber-900">
                      <b>Ghi chú:</b> {order.note}
                    </div>
                  )}
                </div>

                {(next || canCancel) && (
                  <div className="p-3 bg-stone-50 border-t border-stone-100 flex items-center gap-2">
                    {next && (
                      <button
                        disabled={isBusy}
                        onClick={() => onChangeStatus(order.id, next.nextStatus)}
                        className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${next.btnCls}`}
                      >
                        {isBusy ? 'Đang xử lý...' : next.label}
                      </button>
                    )}
                    {canCancel && (
                      <button
                        disabled={isBusy}
                        onClick={() => onCancelOrder(order.id)}
                        className="py-2 px-3 rounded-xl text-xs font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-colors inline-flex items-center space-x-1 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Hủy đơn</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

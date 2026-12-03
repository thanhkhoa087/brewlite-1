'use client';

import React, { useState, useEffect } from 'react';
import { X, Receipt, Clock, CheckCircle, Coffee, AlertCircle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatVnd } from '../utils/pricing.mjs';

interface OrderHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectOrder: (order: any) => void;
  onOrderCancelled?: () => void;
}

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ thanh toán', cls: 'bg-amber-100 text-amber-800' },
  PAID: { label: 'Đã thanh toán', cls: 'bg-emerald-100 text-emerald-800' },
  PREPARING: { label: 'Đang pha chế', cls: 'bg-blue-100 text-blue-800' },
  COMPLETED: { label: 'Hoàn thành', cls: 'bg-stone-200 text-stone-800' },
  CANCELLED: { label: 'Đã hủy', cls: 'bg-red-100 text-red-700' },
};

export function OrderHistoryModal({
  isOpen,
  onClose,
  onSelectOrder,
  onOrderCancelled,
}: OrderHistoryModalProps) {
  const { token, isAuthenticated } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [confirmPaidOrder, setConfirmPaidOrder] = useState<any | null>(null);

  useEffect(() => {
    if (!isOpen || !isAuthenticated) return;
    let active = true;
    setIsLoading(true);
    setError(null);
    setCancelError(null);
    setCancelSuccess(null);
    setConfirmPaidOrder(null);
    api
      .getMyOrders(token || undefined)
      .then((data) => {
        if (active) setOrders(Array.isArray(data) ? data : []);
      })
      .catch((err: any) => {
        if (active) setError(err.message || 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isAuthenticated, token]);

  if (!isOpen) return null;

  const executeCancelOrder = async (order: any) => {
    if (cancellingId === order.id) {
      return;
    }

    const wasPaid = order.status === 'PAID';
    setCancellingId(order.id);
    setCancelError(null);
    setCancelSuccess(null);
    try {
      const res = await api.cancelOrder(order.id, token || undefined);
      setOrders((prev) => {
        const nextOrders = [];
        for (const item of prev) {
          if (item.id === order.id) {
            nextOrders.push(res?.order || { ...item, status: 'CANCELLED' });
          } else {
            nextOrders.push(item);
          }
        }
        return nextOrders;
      });
      setConfirmPaidOrder(null);
      if (wasPaid) {
        setCancelSuccess(
          `Đã hủy đơn #${order.orderCode || order.id}. Tiền sẽ được hoàn lại về ví/tài khoản của bạn.`,
        );
      } else {
        setCancelSuccess(
          `Đã hủy đơn #${order.orderCode || order.id}. Bạn có thể chọn lại món trong giỏ.`,
        );
      }
      if (onOrderCancelled) {
        onOrderCancelled();
      }
    } catch (err: any) {
      setCancelError(err.message || 'Không thể hủy đơn hàng');
    } finally {
      setCancellingId(null);
    }
  };

  const handleCancelClick = (e: React.MouseEvent, order: any) => {
    e.stopPropagation();
    if (order.status === 'PAID') {
      setConfirmPaidOrder(order);
      return;
    }
    executeCancelOrder(order);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md max-h-[85vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        <div className="p-4 border-b border-stone-100 flex items-center justify-between bg-amber-900 text-white">
          <div className="flex items-center space-x-2">
            <Receipt className="w-5 h-5 text-amber-200" />
            <h3 className="font-bold text-sm">Đơn hàng của tôi</h3>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {isLoading && (
            <div className="space-y-2 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-stone-100 rounded-2xl" />
              ))}
            </div>
          )}

          {!isLoading && error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-center space-y-1">
              <AlertCircle className="w-6 h-6 text-red-500 mx-auto" />
              <p className="text-xs text-red-700 font-medium">{error}</p>
            </div>
          )}

          {!isLoading && cancelError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 font-medium">
              {cancelError}
            </div>
          )}

          {!isLoading && cancelSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-medium">
              {cancelSuccess}
            </div>
          )}

          {!isLoading && confirmPaidOrder && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl space-y-2.5">
              <p className="text-xs font-semibold text-amber-950">
                Đơn đã thanh toán nhưng chưa pha chế. Bạn có chắc muốn hủy đơn và hoàn tiền không?
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={cancellingId === confirmPaidOrder.id}
                  onClick={() => setConfirmPaidOrder(null)}
                  className="px-3 py-1.5 bg-white border border-stone-200 text-stone-700 rounded-lg text-[11px] font-semibold hover:bg-stone-100"
                >
                  Không, giữ đơn
                </button>
                <button
                  type="button"
                  disabled={cancellingId === confirmPaidOrder.id}
                  onClick={() => executeCancelOrder(confirmPaidOrder)}
                  className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-[11px] font-bold hover:bg-red-700 disabled:opacity-50"
                >
                  {cancellingId === confirmPaidOrder.id
                    ? 'Đang hoàn tiền...'
                    : 'Xác nhận hủy & hoàn tiền'}
                </button>
              </div>
            </div>
          )}

          {!isLoading && !error && orders.length === 0 && (
            <div className="py-12 text-center space-y-2 text-stone-400">
              <Coffee className="w-10 h-10 mx-auto text-stone-300" />
              <p className="text-sm font-semibold text-stone-600">Chưa có đơn hàng nào</p>
              <p className="text-xs">Hãy đặt món đồ uống đầu tiên của bạn tại BrewLite!</p>
            </div>
          )}

          {!isLoading &&
            !error &&
            orders.map((order) => {
              const badge = STATUS_STYLE[order.status] || {
                label: order.status,
                cls: 'bg-stone-100 text-stone-700',
              };
              return (
                <div
                  key={order.id}
                  onClick={() => {
                    onClose();
                    onSelectOrder(order);
                  }}
                  className="p-3.5 bg-stone-50 hover:bg-amber-50/60 border border-stone-200/70 rounded-2xl cursor-pointer transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-stone-900">
                      #{order.orderCode || order.id}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span className="inline-flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>
                        {order.createdAt
                          ? new Date(order.createdAt).toLocaleString('vi-VN')
                          : 'Vừa đặt'}
                      </span>
                    </span>
                    <span className="font-bold text-amber-900">
                      {formatVnd(order.totalAmount || 0)}
                    </span>
                  </div>
                  {order.items?.length > 0 && (
                    <div className="text-[11px] text-stone-500 flex items-center justify-between pt-1">
                      <span className="flex items-center space-x-1">
                        <CheckCircle className="w-3 h-3 text-emerald-600" />
                        <span>{order.items.length} món • Xem chi tiết</span>
                      </span>
                      {(order.status === 'PENDING' || order.status === 'PAID') && (
                        <button
                          disabled={cancellingId === order.id}
                          onClick={(e) => handleCancelClick(e, order)}
                          className="px-2.5 py-1 bg-red-50 text-red-700 border border-red-200 rounded-lg text-[10px] font-bold hover:bg-red-100 transition-colors disabled:opacity-50"
                        >
                          {cancellingId === order.id ? 'Đang hủy...' : 'Hủy đơn'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

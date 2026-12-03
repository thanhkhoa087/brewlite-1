'use client';

import React, { useState, useEffect } from 'react';
import { X, CheckCircle, Clock, Coffee, Sparkles, XCircle, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { formatVnd } from '../utils/pricing.mjs';

interface OrderTrackerProps {
  order: any;
  onClose: () => void;
  onOrderCancelled?: () => void;
}

const STEPS = [
  { key: 'PENDING', label: 'Tạo đơn', icon: Clock },
  { key: 'PAID', label: 'Đã thanh toán', icon: CheckCircle },
  { key: 'PREPARING', label: 'Đang pha chế', icon: Coffee },
  { key: 'COMPLETED', label: 'Sẵn sàng nhận', icon: Sparkles },
];

const STATUS_TO_STEP: Record<string, number> = {
  PENDING: 0,
  PAID: 1,
  PREPARING: 2,
  COMPLETED: 3,
};

export function OrderTracker({ order, onClose, onOrderCancelled }: OrderTrackerProps) {
  const [liveOrder, setLiveOrder] = useState<any>(order);
  const [refreshing, setRefreshing] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelMessage, setCancelMessage] = useState<string | null>(null);

  const orderId = liveOrder?.id;
  const currentStatus = liveOrder?.status || 'PENDING';
  const isCancelled = currentStatus === 'CANCELLED';
  const isTerminal = currentStatus === 'COMPLETED' || currentStatus === 'CANCELLED';
  const canCustomerCancel = currentStatus === 'PENDING' || currentStatus === 'PAID';
  const currentStep = STATUS_TO_STEP[currentStatus] ?? 0;

  async function fetchLatestOrder(showSpinner = false) {
    if (!orderId) {
      return;
    }
    if (showSpinner) {
      setRefreshing(true);
    }
    try {
      const fresh = await api.getOrder(orderId);
      if (fresh && fresh.id) {
        setLiveOrder((prev: any) => {
          const nextItems = fresh.items && fresh.items.length > 0 ? fresh.items : prev?.items;
          return { ...prev, ...fresh, items: nextItems };
        });
      }
    } catch {
      // Giữ trạng thái hiện tại nếu mạng chập chờn tạm thời
    } finally {
      if (showSpinner) {
        setRefreshing(false);
      }
    }
  }

  // Đồng bộ khi người dùng chọn xem một đơn khác
  useEffect(() => {
    setLiveOrder(order);
    setShowCancelConfirm(false);
    setCancelError(null);
    setCancelMessage(null);
  }, [order]);

  // Khóa cuộn trang nền khi popup đang mở
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  // Tự động gọi API cập nhật trạng thái đơn mỗi 3 giây cho đến khi hoàn thành hoặc hủy
  useEffect(() => {
    if (!orderId || isTerminal) {
      return;
    }

    fetchLatestOrder(false);
    const interval = setInterval(() => {
      fetchLatestOrder(false);
    }, 3000);

    return () => {
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, isTerminal]);

  if (!liveOrder) return null;

  const executeCancel = async () => {
    if (!orderId || isCancelling) {
      return;
    }

    const wasPaid = currentStatus === 'PAID';
    setIsCancelling(true);
    setCancelError(null);
    try {
      const res = await api.cancelOrder(orderId);
      setShowCancelConfirm(false);
      if (res?.order) {
        setLiveOrder((prev: any) => ({
          ...prev,
          ...res.order,
          items: res.order.items?.length ? res.order.items : prev?.items,
        }));
      } else {
        setLiveOrder((prev: any) => ({ ...prev, status: 'CANCELLED' }));
      }
      if (wasPaid) {
        setCancelMessage(
          'Đã hủy đơn hàng. Tiền sẽ được hoàn lại về ví/tài khoản của bạn.',
        );
      } else {
        setCancelMessage('Đã hủy đơn hàng. Bạn có thể chọn lại món trong giỏ.');
      }
      if (onOrderCancelled) {
        onOrderCancelled();
      }
    } catch (err: any) {
      setCancelError(err.message || 'Không thể hủy đơn hàng');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCancelClick = () => {
    if (currentStatus === 'PAID') {
      setShowCancelConfirm(true);
      return;
    }
    executeCancel();
  };

  const isRefunded = liveOrder.payment?.status === 'REFUNDED';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div
          className={`${
            isCancelled ? 'bg-red-700' : 'bg-amber-800'
          } text-white p-5 flex justify-between items-start`}
        >
          <div>
            <span className="text-[10px] uppercase font-bold tracking-widest text-amber-200">
              {isCancelled ? 'Đơn hàng đã hủy' : 'Theo dõi đơn hàng'}
            </span>
            <h3 className="font-bold text-lg mt-0.5">Mã đơn: #{liveOrder.orderCode || 'BWL-LIVE'}</h3>
            {liveOrder.payment?.transactionCode && (
              <p className="text-xs text-amber-100/90 mt-1">
                Giao dịch: {liveOrder.payment.transactionCode}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!isTerminal && (
              <button
                onClick={() => fetchLatestOrder(true)}
                title="Cập nhật trạng thái mới nhất"
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Timeline Progress or Cancelled Notice */}
        <div className="p-6 border-b border-stone-100">
          {isCancelled ? (
            <div className="p-4 bg-red-50 rounded-2xl border border-red-200 text-center space-y-1.5">
              <XCircle className="w-8 h-8 text-red-600 mx-auto" />
              <p className="text-xs font-bold text-red-800">Đơn hàng đã được hủy</p>
              <p className="text-[11px] text-red-700">
                {cancelMessage ||
                  (isRefunded
                    ? 'Tiền sẽ được hoàn lại về ví/tài khoản của bạn.'
                    : 'Đơn hàng này đã bị hủy. Bạn có thể đặt lại đơn mới bất cứ lúc nào.')}
              </p>
            </div>
          ) : (
            <>
              <div className="relative flex justify-between">
                {/* Horizontal line */}
                <div className="absolute top-4 left-4 right-4 h-0.5 bg-stone-200 -z-0">
                  <div
                    className="h-full bg-amber-800 transition-all duration-700"
                    style={{ width: `${(currentStep / (STEPS.length - 1)) * 100}%` }}
                  />
                </div>

                {STEPS.map((step, idx) => {
                  const Icon = step.icon;
                  const isPassed = idx <= currentStep;
                  const isCurrent = idx === currentStep;

                  return (
                    <div key={step.key} className="flex flex-col items-center relative z-10">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                          isPassed
                            ? 'bg-amber-800 text-white ring-4 ring-amber-100 shadow'
                            : 'bg-stone-200 text-stone-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className={`text-[10px] mt-2 font-medium ${
                          isCurrent
                            ? 'text-amber-900 font-bold'
                            : isPassed
                              ? 'text-stone-700'
                              : 'text-stone-400'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Current Status Message */}
              <div className="mt-6 p-3 bg-amber-50 rounded-2xl border border-amber-200/70 text-center space-y-1">
                <p className="text-xs font-semibold text-amber-900">
                  {currentStep === 0 && 'Đơn hàng đã được tạo. Vui lòng hoàn tất thanh toán.'}
                  {currentStep === 1 && 'Đã thanh toán! Quán đang tiếp nhận đơn của bạn.'}
                  {currentStep === 2 && 'Quán đang pha chế đồ uống cho bạn...'}
                  {currentStep === 3 && 'Đồ uống đã sẵn sàng! Mời bạn đến quầy nhận món nhé.'}
                </p>
                {!isTerminal && (
                  <p className="text-[10px] text-amber-700/80">
                    Trạng thái đơn hàng được cập nhật tự động
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Order Details */}
        <div className="p-5 max-h-48 overflow-y-auto space-y-2 text-xs">
          <h4 className="font-bold text-stone-800 uppercase tracking-wider text-[11px] mb-2">
            Món đã đặt
          </h4>
          {liveOrder.items?.map((item: any, i: number) => (
            <div key={i} className="flex justify-between py-1 border-b border-stone-100 gap-2">
              <div className="text-stone-700">
                <span>
                  {item.quantity}x {item.product?.name || item.name || 'Đồ uống'} ({item.size})
                </span>
                {Array.isArray(item.toppings) && item.toppings.length > 0 && (
                  <p className="text-[10px] text-stone-400">
                    Topping: {item.toppings.join(', ')}
                  </p>
                )}
              </div>
              <span className="font-bold text-stone-900 shrink-0">
                {formatVnd(item.unitPrice * item.quantity)}
              </span>
            </div>
          ))}

          <div className="flex justify-between pt-2 font-bold text-sm text-stone-900">
            <span>Tổng thanh toán</span>
            <span className="text-amber-900">{formatVnd(liveOrder.totalAmount || 0)}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-stone-50 border-t border-stone-100 space-y-2.5">
          {cancelError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-[11px] text-red-700 font-medium">
              {cancelError}
            </div>
          )}

          {canCustomerCancel && showCancelConfirm && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
              <p className="text-xs font-semibold text-amber-950">
                Đơn đã thanh toán nhưng chưa pha chế. Bạn có chắc muốn hủy đơn và hoàn tiền không?
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setShowCancelConfirm(false)}
                  className="px-3 py-1.5 bg-white border border-stone-200 text-stone-700 rounded-lg text-[11px] font-semibold hover:bg-stone-100"
                >
                  Không, giữ đơn
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={executeCancel}
                  className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-[11px] font-bold hover:bg-red-700 disabled:opacity-50"
                >
                  {isCancelling ? 'Đang hoàn tiền...' : 'Xác nhận hủy & hoàn tiền'}
                </button>
              </div>
            </div>
          )}

          {canCustomerCancel && !showCancelConfirm && (
            <button
              type="button"
              disabled={isCancelling}
              onClick={handleCancelClick}
              className="w-full bg-red-50 text-red-700 border border-red-200 font-bold py-2.5 rounded-xl text-xs hover:bg-red-100 disabled:opacity-50"
            >
              {isCancelling ? 'Đang hủy đơn...' : 'Hủy đơn'}
            </button>
          )}

          <button
            onClick={onClose}
            className="w-full bg-stone-900 text-white font-semibold py-3 rounded-xl text-xs hover:bg-black"
          >
            Quay lại thực đơn
          </button>
        </div>
      </div>
    </div>
  );
}

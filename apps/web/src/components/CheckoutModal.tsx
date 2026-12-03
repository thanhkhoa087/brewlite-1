'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, CreditCard, ShieldCheck, Loader2, XCircle, Clock } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { computeCartSummary, formatVnd } from '../utils/pricing.mjs';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderSuccess: (order: any) => void;
  onInventoryChanged?: () => void;
  promoCode?: string;
  orderNote?: string;
  resetSignal?: number;
}

const PENDING_TTL_MS = 15 * 60 * 1000;

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CheckoutModal({
  isOpen,
  onClose,
  onOrderSuccess,
  onInventoryChanged,
  promoCode,
  orderNote,
  resetSignal = 0,
}: CheckoutModalProps) {
  const { items, clearCart } = useCart();
  const { token } = useAuth();
  const [method, setMethod] = useState<'MOMO' | 'CREDIT_CARD'>('MOMO');
  const [simulateFail, setSimulateFail] = useState(false);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [pendingOrder, setPendingOrder] = useState<any | null>(null);
  const [pendingSignature, setPendingSignature] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(15 * 60);

  const creatingRef = useRef(false);
  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const orderKeyRef = useRef<{ signature: string; key: string } | null>(null);

  const getOrderIdempotencyKey = (signature: string) => {
    if (!orderKeyRef.current || orderKeyRef.current.signature !== signature) {
      orderKeyRef.current = {
        signature,
        key: `order_idem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      };
    }
    return orderKeyRef.current.key;
  };

  const cartSignature = JSON.stringify({
    items: items.map((i) => `${i.id}:${i.quantity}`),
    promoCode: promoCode || '',
    orderNote: orderNote || '',
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Reset pendingOrder nếu đơn chờ đã bị hủy từ bên ngoài (VD: trong Lịch sử đơn hàng)
  useEffect(() => {
    if (resetSignal > 0) {
      setPendingOrder(null);
      setPendingSignature('');
      setIdempotencyKey(null);
      orderKeyRef.current = null;
    }
  }, [resetSignal]);

  // Khóa cuộn trang & tự động tạo đơn PENDING giữ nguyên liệu ngay khi mở màn thanh toán
  useEffect(() => {
    if (!isOpen) {
      setErrorMessage('');
      setSimulateFail(false);
      return;
    }

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const ensurePendingOrder = async () => {
      if (items.length === 0 || creatingRef.current) {
        return;
      }

      if (pendingOrder && pendingSignature === cartSignature) {
        return;
      }

      creatingRef.current = true;
      setIsCreatingOrder(true);
      setErrorMessage('');

      try {
        // Nếu giỏ hàng vừa bị sửa sau khi đã tạo đơn chờ cũ -> hủy đơn cũ để hoàn kho trước
        if (pendingOrder && pendingSignature !== cartSignature) {
          await api.cancelOrder(pendingOrder.id, token || undefined).catch(() => {});
          if (isMountedRef.current) {
            setPendingOrder(null);
            setIdempotencyKey(null);
          }
        }

        const orderIdemKey = getOrderIdempotencyKey(cartSignature);
        const created = await api.createOrder(
          items,
          token || undefined,
          orderNote,
          promoCode,
          orderIdemKey,
        );
        const freshKey = `idem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

        if (isMountedRef.current) {
          setPendingOrder(created);
          setPendingSignature(cartSignature);
          setIdempotencyKey(freshKey);
          if (onInventoryChanged) {
            onInventoryChanged();
          }
        }
      } catch (err: any) {
        if (isMountedRef.current) {
          setErrorMessage(err.message || 'Không thể tạo đơn hàng. Vui lòng thử lại.');
        }
      } finally {
        creatingRef.current = false;
        if (isMountedRef.current) {
          setIsCreatingOrder(false);
        }
      }
    };

    ensurePendingOrder();

    return () => {
      document.body.style.overflow = originalOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, cartSignature]);

  // Đếm ngược 15 phút giữ kho cho đơn PENDING
  useEffect(() => {
    if (!isOpen || !pendingOrder) {
      return;
    }

    const createdMs = pendingOrder.createdAt
      ? new Date(pendingOrder.createdAt).getTime()
      : Date.now();
    const expiresAtMs = createdMs + PENDING_TTL_MS;

    const updateRemaining = () => {
      const secs = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(secs);
      if (secs === 0) {
        const expiredOrderId = pendingOrder.id;
        setPendingOrder(null);
        setPendingSignature('');
        setIdempotencyKey(null);
        orderKeyRef.current = null;
        api
          .cancelOrder(expiredOrderId, token || undefined)
          .catch(() => {})
          .finally(() => {
            if (onInventoryChanged) {
              onInventoryChanged();
            }
          });
        setErrorMessage(
          'Đơn hàng đã quá hạn thanh toán 15 phút và được tự động hủy. Giỏ hàng của bạn vẫn được giữ nguyên để đặt lại.',
        );
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pendingOrder]);

  if (!isOpen) return null;

  const summary = computeCartSummary(items, promoCode);
  const displaySubTotal =
    typeof pendingOrder?.subTotal === 'number' ? pendingOrder.subTotal : summary.subTotal;
  const displayDiscount =
    typeof pendingOrder?.discountAmount === 'number'
      ? pendingOrder.discountAmount
      : summary.discountAmount;
  const finalAmount =
    typeof pendingOrder?.totalAmount === 'number' ? pendingOrder.totalAmount : summary.finalAmount;

  const handleCheckout = async () => {
    if (submittingRef.current || isSubmitting || isCreatingOrder || isCancelling) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage('');

    try {
      let orderToPay = pendingOrder;
      if (!orderToPay) {
        const orderIdemKey = getOrderIdempotencyKey(cartSignature);
        orderToPay = await api.createOrder(
          items,
          token || undefined,
          orderNote,
          promoCode,
          orderIdemKey,
        );
        setPendingOrder(orderToPay);
        setPendingSignature(cartSignature);
      }

      let keyToUse = idempotencyKey;
      if (!keyToUse) {
        keyToUse = `idem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        setIdempotencyKey(keyToUse);
      }

      const chargeAmount =
        typeof orderToPay.totalAmount === 'number' ? orderToPay.totalAmount : finalAmount;

      const paymentRes = await api.processPayment(
        orderToPay.id,
        method,
        chargeAmount,
        keyToUse,
        simulateFail ? 'INSUFFICIENT_FUNDS' : undefined,
      );

      setPendingOrder(null);
      setPendingSignature('');
      setIdempotencyKey(null);
      orderKeyRef.current = null;
      setSimulateFail(false);
      clearCart();
      onClose();
      onOrderSuccess({ ...orderToPay, payment: paymentRes, status: 'PAID' });
    } catch (err: any) {
      const msg = err.message || 'Thanh toán không thành công. Vui lòng thử lại.';
      const nextRetryKey = `idem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      if (msg.includes('đã bị hủy')) {
        // Chỉ reset đơn chờ khi đơn thực sự đã bị hủy hoặc quá hạn
        setPendingOrder(null);
        setPendingSignature('');
        setIdempotencyKey(null);
        orderKeyRef.current = null;
        if (onInventoryChanged) {
          onInventoryChanged();
        }
        setErrorMessage(msg);
      } else if (simulateFail || msg.includes('không đủ')) {
        // Giữ nguyên đơn PENDING hiện tại để khách thử thanh toán lại trên cùng mã đơn
        setIdempotencyKey(nextRetryKey);
        setErrorMessage(
          'Thanh toán không thành công (số dư không đủ). Vui lòng thử lại hoặc đổi phương thức thanh toán.',
        );
      } else {
        setIdempotencyKey(nextRetryKey);
        setErrorMessage(msg);
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCancelPendingOrder = async () => {
    if (!pendingOrder || isCancelling || isSubmitting) {
      return;
    }

    setIsCancelling(true);
    setErrorMessage('');

    try {
      await api.cancelOrder(pendingOrder.id, token || undefined);
      setPendingOrder(null);
      setPendingSignature('');
      setIdempotencyKey(null);
      orderKeyRef.current = null;
      setSimulateFail(false);
      if (onInventoryChanged) {
        onInventoryChanged();
      }
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Không thể hủy đơn hàng');
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-stone-100 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-stone-900">Thanh toán đơn hàng</h3>
              <p className="text-[10px] text-stone-500">
                {pendingOrder
                  ? 'Đơn hàng đã được tạo. Vui lòng hoàn tất thanh toán.'
                  : 'Chọn phương thức và xác nhận thanh toán.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-stone-100 text-stone-500 flex items-center justify-center hover:bg-stone-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Trạng thái đơn chờ thanh toán */}
          {isCreatingOrder ? (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex items-center space-x-2.5 text-xs text-amber-900">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Đang tạo đơn hàng của bạn...</span>
            </div>
          ) : (
            pendingOrder && (
              <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-xs text-stone-900">
                    Đơn #{pendingOrder.orderCode}
                  </p>
                  <p className="text-[11px] text-stone-500 mt-0.5">
                    {items.length} món • Vui lòng thanh toán trong {formatCountdown(remainingSeconds)}
                  </p>
                </div>
                <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                  <Clock className="w-3 h-3" />
                  <span>Chờ thanh toán</span>
                </span>
              </div>
            )
          )}

          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 leading-relaxed">
              {errorMessage}
            </div>
          )}

          {/* Payment Methods */}
          <div>
            <label className="text-xs font-bold text-stone-700 block mb-2 uppercase tracking-wide">
              Phương thức thanh toán
            </label>
            <div className="space-y-2">
              {/* MoMo */}
              <div
                onClick={() => setMethod('MOMO')}
                className={`flex items-center justify-between p-3 rounded-2xl border cursor-pointer transition-all ${
                  method === 'MOMO'
                    ? 'border-pink-600 bg-pink-50/50 shadow-sm'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 rounded-lg bg-pink-600 text-white flex items-center justify-center font-black text-[10px]">
                    MoMo
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-stone-900">Ví điện tử MoMo</h5>
                    <p className="text-[10px] text-stone-500">Thanh toán nhanh qua ví MoMo</p>
                  </div>
                </div>
                <input
                  type="radio"
                  name="payment"
                  checked={method === 'MOMO'}
                  onChange={() => setMethod('MOMO')}
                  className="accent-pink-600"
                />
              </div>

              {/* ATM / Card */}
              <div
                onClick={() => setMethod('CREDIT_CARD')}
                className={`flex items-center justify-between p-3 rounded-2xl border cursor-pointer transition-all ${
                  method === 'CREDIT_CARD'
                    ? 'border-amber-800 bg-amber-50/50 shadow-sm'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 rounded-lg bg-amber-800 text-white flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-stone-900">Thẻ ngân hàng / ATM</h5>
                    <p className="text-[10px] text-stone-500">Thanh toán qua thẻ ATM nội địa / quốc tế</p>
                  </div>
                </div>
                <input
                  type="radio"
                  name="payment"
                  checked={method === 'CREDIT_CARD'}
                  onChange={() => setMethod('CREDIT_CARD')}
                  className="accent-amber-800"
                />
              </div>

              {/* Checkbox thử nghiệm thanh toán thất bại */}
              <label className="flex items-start space-x-2.5 p-3 rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 cursor-pointer text-[11px] text-stone-600">
                <input
                  type="checkbox"
                  checked={simulateFail}
                  onChange={(e) => setSimulateFail(e.target.checked)}
                  className="mt-0.5 accent-amber-800 rounded"
                />
                <span>
                  <b className="text-stone-800">Tùy chọn thử nghiệm:</b> Mô phỏng thanh toán không
                  thành công (số dư không đủ).
                </span>
              </label>
            </div>
          </div>

          {orderNote && (
            <div className="p-2.5 bg-stone-50 border border-stone-200/70 rounded-xl text-[11px] text-stone-600">
              <b className="text-stone-800">Ghi chú cho quán:</b> {orderNote}
            </div>
          )}

          {/* Amount Overview */}
          <div className="bg-stone-50 p-3.5 rounded-2xl border border-stone-100 space-y-1.5 text-xs">
            <div className="flex justify-between text-stone-500">
              <span>Tạm tính ({items.length} món)</span>
              <span>{formatVnd(displaySubTotal)}</span>
            </div>
            {displayDiscount > 0 && (
              <div className="flex justify-between text-emerald-600 font-medium">
                <span>Ưu đãi ({promoCode})</span>
                <span>-{formatVnd(displayDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1.5 border-t border-stone-200 font-bold">
              <span className="text-stone-900">Tổng cộng</span>
              <span className="text-base text-amber-900">{formatVnd(finalAmount)}</span>
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleCheckout}
              disabled={isSubmitting || isCreatingOrder || isCancelling}
              className="w-full bg-amber-800 text-white font-bold py-3.5 px-4 rounded-xl shadow-md hover:bg-amber-900 active:scale-[0.98] transition-all flex items-center justify-center space-x-2 text-xs disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang thanh toán...</span>
                </>
              ) : (
                <span>Thanh toán • {formatVnd(finalAmount)}</span>
              )}
            </button>

            {pendingOrder && (
              <button
                type="button"
                onClick={handleCancelPendingOrder}
                disabled={isCancelling || isSubmitting}
                className="w-full py-2.5 px-4 rounded-xl border border-stone-200 bg-white text-stone-700 font-semibold text-xs hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors flex items-center justify-center space-x-1.5 disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" />
                <span>{isCancelling ? 'Đang hủy đơn...' : 'Hủy đơn này'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

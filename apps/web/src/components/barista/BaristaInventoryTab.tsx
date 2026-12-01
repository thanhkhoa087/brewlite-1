'use client';

import React from 'react';
import { Product } from '../../services/api';

export interface IngredientItem {
  id: string;
  name: string;
  unit: string;
  stockQuantity: number;
  updatedAt?: string;
}

// Đồng bộ đúng 9 ID và định mức khởi tạo từ apps/api/src/products/inventory.data.ts
export const INITIAL_MAX_STOCK: Record<string, number> = {
  'ing-coffee': 500,
  'ing-milk': 2000,
  'ing-condensed-milk': 1000,
  'ing-oolong-tea': 450,
  'ing-black-tea': 500,
  'ing-jasmine-tea': 600,
  'ing-peach-syrup': 900,
  'ing-golden-pearl': 1000,
  'ing-butter-dough': 25,
};

interface BaristaInventoryTabProps {
  ingredients: IngredientItem[];
  products: Product[];
}

export function BaristaInventoryTab({ ingredients, products }: BaristaInventoryTabProps) {
  return (
    <div className="space-y-5">
      <section className="bg-white rounded-3xl border border-stone-200 shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-sm text-stone-900">
              Tồn kho nguyên vật liệu thô (BOM)
            </h2>
            <p className="text-xs text-stone-500">
              Tự động trừ khi có đơn mới và hoàn lại ngay khi đơn bị hủy
            </p>
          </div>
          <span className="text-xs font-semibold text-amber-900 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
            {ingredients.length} nguyên liệu
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ingredients.map((ing) => {
            const maxRef = Math.max(INITIAL_MAX_STOCK[ing.id] || 100, ing.stockQuantity || 1);
            const pct = Math.min(100, Math.round((ing.stockQuantity / maxRef) * 100));
            const isOut = ing.stockQuantity <= 0;
            const isLow = !isOut && pct <= 20;

            let cardClass = 'bg-stone-50 border-stone-200/80';
            let badgeText = 'Đủ dùng';
            let badgeClass = 'bg-emerald-100 text-emerald-800';
            let barClass = 'bg-emerald-600';

            if (isOut) {
              cardClass = 'bg-red-50/70 border-red-200';
              badgeText = 'Hết hàng';
              badgeClass = 'bg-red-600 text-white';
              barClass = 'bg-red-600';
            } else if (isLow) {
              cardClass = 'bg-amber-50/70 border-amber-200';
              badgeText = 'Sắp hết';
              badgeClass = 'bg-amber-500 text-white';
              barClass = 'bg-amber-500';
            }

            return (
              <div key={ing.id} className={`p-4 rounded-2xl border ${cardClass} space-y-2`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-xs text-stone-900">{ing.name}</h3>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badgeClass}`}
                  >
                    {badgeText}
                  </span>
                </div>

                <div className="flex items-baseline space-x-1">
                  <span className="text-xl font-extrabold text-stone-900">
                    {ing.stockQuantity.toLocaleString('vi-VN')}
                  </span>
                  <span className="text-xs font-semibold text-stone-500">{ing.unit}</span>
                </div>

                <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sellable Cups Capacity per Product */}
      <section className="bg-white rounded-3xl border border-stone-200 shadow-sm p-5 space-y-3">
        <div>
          <h2 className="font-bold text-sm text-stone-900">
            Số ly / phần còn có thể phục vụ theo định lượng kho
          </h2>
          <p className="text-xs text-stone-500">
            Tính tự động từ công thức BOM (ProductIngredient) trên Backend
          </p>
        </div>

        <div className="divide-y divide-stone-100">
          {products.map((prod) => {
            let stockBadgeClass = 'bg-emerald-100 text-emerald-800';
            if (prod.stock <= 0) {
              stockBadgeClass = 'bg-red-100 text-red-700';
            } else if (prod.stock <= 5) {
              stockBadgeClass = 'bg-amber-100 text-amber-800';
            }

            return (
              <div
                key={prod.id}
                className="py-2.5 flex items-center justify-between text-xs gap-3"
              >
                <div>
                  <p className="font-bold text-stone-900">{prod.name}</p>
                  <p className="text-[11px] text-stone-500">{prod.category}</p>
                </div>
                <span className={`font-bold px-3 py-1 rounded-full ${stockBadgeClass}`}>
                  Còn {prod.stock} phần
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

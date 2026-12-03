'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { CartItem } from '../services/api';

interface CartContextType {
  items: CartItem[];
  addToCart: (item: CartItem) => void;
  updateQuantity: (id: string, delta: number) => void;
  removeFromCart: (id: string) => void;
  clearCart: () => void;
  totalAmount: number;
  totalQuantity: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

function areSameToppings(listA: string[], listB: string[]): boolean {
  if (listA.length !== listB.length) {
    return false;
  }
  const sortedA = [...listA].sort();
  const sortedB = [...listB].sort();
  for (let i = 0; i < sortedA.length; i++) {
    if (sortedA[i] !== sortedB[i]) {
      return false;
    }
  }
  return true;
}

function isSameCartConfig(itemA: CartItem, itemB: CartItem): boolean {
  if (itemA.productId !== itemB.productId) return false;
  if (itemA.size !== itemB.size) return false;
  if (itemA.sweetLevel !== itemB.sweetLevel) return false;
  if (itemA.iceLevel !== itemB.iceLevel) return false;
  return areSameToppings(itemA.toppings, itemB.toppings);
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('brewlite_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setItems(parsed);
        }
      }
    } catch {
      // Bỏ qua nếu dữ liệu localStorage bị lỗi định dạng
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }
    try {
      localStorage.setItem('brewlite_cart', JSON.stringify(items));
    } catch {
      // Bỏ qua nếu trình duyệt chặn localStorage
    }
  }, [items, isLoaded]);

  const addToCart = (newItem: CartItem) => {
    setItems((prev) => {
      const nextItems: CartItem[] = [];
      let foundExisting = false;

      for (const item of prev) {
        if (isSameCartConfig(item, newItem)) {
          foundExisting = true;
          nextItems.push({
            ...item,
            quantity: item.quantity + newItem.quantity,
          });
        } else {
          nextItems.push(item);
        }
      }

      if (!foundExisting) {
        nextItems.push({
          ...newItem,
          toppings: [...newItem.toppings].sort(),
        });
      }

      return nextItems;
    });
  };

  const updateQuantity = (id: string, delta: number) => {
    setItems((prev) => {
      const nextItems: CartItem[] = [];
      for (const item of prev) {
        if (item.id === id) {
          const newQty = item.quantity + delta;
          if (newQty > 0) {
            nextItems.push({ ...item, quantity: newQty });
          }
        } else {
          nextItems.push(item);
        }
      }
      return nextItems;
    });
  };

  const removeFromCart = (id: string) => {
    setItems((prev) => {
      const nextItems: CartItem[] = [];
      for (const item of prev) {
        if (item.id !== id) {
          nextItems.push(item);
        }
      }
      return nextItems;
    });
  };

  const clearCart = () => {
    setItems([]);
    try {
      localStorage.removeItem('brewlite_promo');
    } catch {
      // Bỏ qua nếu trình duyệt chặn localStorage
    }
  };

  let totalAmount = 0;
  let totalQuantity = 0;
  for (const item of items) {
    totalAmount += item.unitPrice * item.quantity;
    totalQuantity += item.quantity;
  }

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
        totalAmount,
        totalQuantity,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used within a CartProvider');
  return context;
}

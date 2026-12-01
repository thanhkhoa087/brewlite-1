'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChefHat, ArrowLeft, Lock, Mail, Loader2 } from 'lucide-react';
import { api } from '../../services/api';

interface BaristaLoginFormProps {
  isAuthenticated: boolean;
  userEmail?: string;
  onLogout: () => void;
  onLoginSuccess: (token: string, user: any) => void;
}

const STAFF_ROLES = ['BARISTA', 'MANAGER', 'ADMIN'];

export function BaristaLoginForm({
  isAuthenticated,
  userEmail,
  onLogout,
  onLoginSuccess,
}: BaristaLoginFormProps) {
  const [email, setEmail] = useState('barista@brewlite.vn');
  const [password, setPassword] = useState('Barista@123');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');

    try {
      const res = await api.login(email, password);
      const role = res.user?.role || '';
      if (!STAFF_ROLES.includes(role)) {
        setLoginError('Tài khoản này không có quyền Barista/Quản lý');
        return;
      }
      onLoginSuccess(res.accessToken, res.user);
    } catch (err: any) {
      setLoginError(err.message || 'Đăng nhập thất bại');
    } finally {
      setLoginLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-stone-200 overflow-hidden">
        <div className="bg-amber-900 text-white p-6 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-800 flex items-center justify-center">
              <ChefHat className="w-6 h-6 text-amber-200" />
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight">Quầy Barista – BrewLite</h1>
              <p className="text-xs text-amber-200">Quản lý đơn hàng & Tồn kho nguyên liệu</p>
            </div>
          </div>
          <Link
            href="/"
            className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors"
            title="Quay lại thực đơn"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>

        <form onSubmit={handleStaffLogin} className="p-6 space-y-4">
          {isAuthenticated && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center justify-between">
              <span>Đang đăng nhập tài khoản khách ({userEmail}).</span>
              <button
                type="button"
                onClick={onLogout}
                className="font-bold text-red-700 hover:underline ml-2 shrink-0"
              >
                Đăng xuất
              </button>
            </div>
          )}

          {loginError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
              {loginError}
            </div>
          )}

          <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-600 space-y-1">
            <p className="font-bold text-stone-800">Tài khoản Barista mặc định (Seed):</p>
            <p>
              Email: <code className="font-semibold text-amber-900">barista@brewlite.vn</code>
            </p>
            <p>
              Mật khẩu: <code className="font-semibold text-amber-900">Barista@123</code>
            </p>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">Email nhân viên</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-stone-200 rounded-xl text-xs focus:outline-none focus:border-amber-800"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">Mật khẩu</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-stone-200 rounded-xl text-xs focus:outline-none focus:border-amber-800"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loginLoading}
            className="w-full bg-amber-800 hover:bg-amber-900 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center space-x-2 transition-colors disabled:opacity-50"
          >
            {loginLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span>Đăng nhập Quầy Barista</span>
            )}
          </button>

          <div className="text-center pt-1">
            <Link href="/" className="text-xs text-stone-500 hover:text-amber-800 font-medium">
              ← Quay lại trang đặt món cho khách hàng
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Coffee, ArrowLeft, Mail, Lock, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getRedirectTarget(): string {
  if (typeof window === 'undefined') {
    return '/';
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get('checkout') === '1') {
    return `/?${params.toString()}`;
  }
  return '/';
}

export default function LoginPage() {
  const router = useRouter();
  const { login, isAuthenticated } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [querySuffix, setQuerySuffix] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setQuerySuffix(window.location.search || '');
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      router.replace(getRedirectTarget());
    }
  }, [isAuthenticated, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!EMAIL_REGEX.test(email.trim())) {
      setError('Email không đúng định dạng');
      return;
    }
    if (!password) {
      setError('Vui lòng nhập mật khẩu');
      return;
    }

    setLoading(true);
    try {
      const res = await api.login(email.trim(), password);
      login(res.accessToken, res.user);
      router.replace(getRedirectTarget());
    } catch (err: any) {
      setError(err.message || 'Đăng nhập thất bại');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto min-h-screen bg-stone-50/60 pb-12 shadow-xl border-x border-stone-200/50">
      {/* Header */}
      <header className="w-full bg-white border-b border-amber-100 shadow-sm">
        <div className="px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center space-x-2">
            <div className="w-10 h-10 rounded-xl bg-amber-800 flex items-center justify-center text-white shadow-md">
              <Coffee className="w-5 h-5 text-amber-200" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-stone-900 leading-tight">BrewLite</h1>
              <p className="text-[10px] uppercase tracking-wider text-amber-700 font-medium">
                Coffee &amp; Tea SGU
              </p>
            </div>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="px-5 pt-5 space-y-5">
        <Link
          href="/"
          className="inline-flex items-center space-x-1.5 text-xs font-medium text-stone-500 hover:text-amber-800"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại thực đơn</span>
        </Link>

        <div>
          <h2 className="text-2xl font-bold text-stone-900">Đăng nhập</h2>
          <p className="text-xs text-stone-500 mt-1">
            Đăng nhập để đặt món và theo dõi đơn hàng.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-white p-5 rounded-3xl border border-stone-200/70 shadow-sm space-y-4"
        >
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="email"
                placeholder="customer@sgu.edu.vn"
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
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-12 py-2 border border-stone-200 rounded-xl text-xs focus:outline-none focus:border-amber-800"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2 text-[11px] font-semibold text-stone-500 hover:text-amber-800"
              >
                {showPassword ? 'Ẩn' : 'Hiện'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-800 text-white font-bold py-3 px-4 rounded-xl shadow-md hover:bg-amber-900 active:scale-[0.98] transition-all flex items-center justify-center space-x-2 text-xs disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Đăng nhập</span>}
          </button>
        </form>

        <p className="text-center text-xs text-stone-600">
          Chưa có tài khoản?{' '}
          <Link
            href={`/register${querySuffix}`}
            className="text-amber-800 font-bold hover:underline"
          >
            Đăng ký
          </Link>
        </p>
      </main>
    </div>
  );
}

'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Coffee, ArrowLeft, User, Mail, Phone, Lock, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';

const PHONE_REGEX = /^(0|\+84)\d{9}$/;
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

export default function RegisterPage() {
  const router = useRouter();
  const { login, isAuthenticated } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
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

  const isConfirmMismatch = confirmPassword.length > 0 && confirmPassword !== password;
  const isPhoneInvalid = phoneNumber.trim().length > 0 && !PHONE_REGEX.test(phoneNumber.trim());

  const validateForm = (): string | null => {
    if (!fullName.trim()) {
      return 'Họ và tên không được để trống';
    }
    if (!EMAIL_REGEX.test(email.trim())) {
      return 'Email không đúng định dạng';
    }
    if (!phoneNumber.trim()) {
      return 'Vui lòng nhập số điện thoại để nhận thông báo đơn hàng';
    }
    if (!PHONE_REGEX.test(phoneNumber.trim())) {
      return 'Số điện thoại không hợp lệ (gồm 10 số, bắt đầu bằng 0 hoặc +84)';
    }
    if (password.length < 8) {
      return 'Mật khẩu tối thiểu 8 ký tự';
    }
    if (confirmPassword !== password) {
      return 'Mật khẩu nhập lại chưa khớp';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    try {
      const res = await api.register(
        email.trim(),
        password,
        fullName.trim(),
        phoneNumber.trim(),
      );
      login(res.accessToken, res.user);
      router.replace(getRedirectTarget());
    } catch (err: any) {
      setError(err.message || 'Đăng ký thất bại');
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
          <h2 className="text-2xl font-bold text-stone-900">Tạo tài khoản</h2>
          <p className="text-xs text-stone-500 mt-1">
            Một phút đăng ký, nhiều ngày cà phê ngon.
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
            <label className="text-xs font-semibold text-stone-700 block mb-1">Họ và tên</label>
            <div className="relative">
              <User className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Nguyễn Văn A"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-stone-200 rounded-xl text-xs focus:outline-none focus:border-amber-800"
              />
            </div>
          </div>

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
            <label className="text-xs font-semibold text-stone-700 block mb-1">
              Số điện thoại
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="tel"
                placeholder="0901234567"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className={`w-full pl-9 pr-3 py-2 border rounded-xl text-xs focus:outline-none ${
                  isPhoneInvalid
                    ? 'border-red-400 focus:border-red-500'
                    : 'border-stone-200 focus:border-amber-800'
                }`}
              />
            </div>
            {isPhoneInvalid && (
              <p className="text-[11px] text-red-600 mt-1">
                Số điện thoại phải gồm 10 số, bắt đầu bằng 0 hoặc +84
              </p>
            )}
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
            <p className="text-[10px] text-stone-400 mt-1">Tối thiểu 8 ký tự.</p>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">
              Nhập lại mật khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={`w-full pl-9 pr-12 py-2 border rounded-xl text-xs focus:outline-none ${
                  isConfirmMismatch
                    ? 'border-red-400 focus:border-red-500'
                    : 'border-stone-200 focus:border-amber-800'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-2 text-[11px] font-semibold text-stone-500 hover:text-amber-800"
              >
                {showConfirmPassword ? 'Ẩn' : 'Hiện'}
              </button>
            </div>
            {isConfirmMismatch && (
              <p className="text-[11px] text-red-600 mt-1">Mật khẩu nhập lại chưa khớp</p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-800 text-white font-bold py-3 px-4 rounded-xl shadow-md hover:bg-amber-900 active:scale-[0.98] transition-all flex items-center justify-center space-x-2 text-xs disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Tạo tài khoản</span>}
          </button>
        </form>

        <p className="text-center text-xs text-stone-600">
          Đã có tài khoản?{' '}
          <Link
            href={`/login${querySuffix}`}
            className="text-amber-800 font-bold hover:underline"
          >
            Đăng nhập
          </Link>
        </p>
      </main>
    </div>
  );
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export interface Product {
  id: string;
  name: string;
  description: string;
  category: string;
  basePrice: number;
  imageUrl: string;
  stock: number;
  isAvailable: boolean;
}

export interface CartItem {
  id: string;
  productId: string;
  name: string;
  category?: string;
  basePrice: number;
  size: 'S' | 'M' | 'L';
  sweetLevel: number;
  iceLevel: number;
  toppings: string[];
  unitPrice: number;
  quantity: number;
  imageUrl: string;
}

async function parseJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function getAuthToken(token?: string): string | null {
  if (token) {
    return token;
  }
  if (typeof window !== 'undefined') {
    return localStorage.getItem('brewlite_token');
  }
  return null;
}

function getErrorMessage(data: any, fallbackMessage: string): string {
  if (Array.isArray(data?.message)) {
    return data.message.join(', ');
  }
  if (typeof data?.message === 'string' && data.message.trim() !== '') {
    return data.message;
  }
  return fallbackMessage;
}

async function request(
  path: string,
  method = 'GET',
  body?: any,
  needAuth = false,
  token?: string,
  extraHeaders?: Record<string, string>,
  fallbackError = 'Không thể kết nối đến máy chủ',
): Promise<any> {
  const headers: Record<string, string> = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (needAuth) {
    const effectiveToken = getAuthToken(token);
    if (effectiveToken) {
      headers['Authorization'] = `Bearer ${effectiveToken}`;
    }
  }

  if (extraHeaders) {
    for (const key of Object.keys(extraHeaders)) {
      headers[key] = extraHeaders[key];
    }
  }

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(getErrorMessage(data, fallbackError));
  }
  return data;
}

export const api = {
  getProducts(category?: string): Promise<Product[]> {
    let path = '/products';
    if (category && category !== 'Tất cả') {
      path = `/products?category=${encodeURIComponent(category)}`;
    }
    return request(path, 'GET', undefined, false, undefined, undefined, 'Không thể tải danh sách sản phẩm');
  },

  getProduct(id: string): Promise<Product> {
    return request(`/products/${id}`, 'GET', undefined, false, undefined, undefined, 'Không thể tải chi tiết sản phẩm');
  },

  login(email: string, password: string) {
    return request('/auth/login', 'POST', { email, password }, false, undefined, undefined, 'Đăng nhập thất bại');
  },

  register(email: string, password: string, fullName: string) {
    return request('/auth/register', 'POST', { email, password, fullName }, false, undefined, undefined, 'Đăng ký thất bại');
  },

  createOrder(items: CartItem[], token?: string, note?: string, promotionCode?: string) {
    const formattedItems = [];
    for (const item of items) {
      formattedItems.push({
        productId: item.productId,
        size: item.size,
        sweetLevel: item.sweetLevel,
        iceLevel: item.iceLevel,
        toppings: item.toppings,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      });
    }

    const payload = {
      items: formattedItems,
      note,
      promotionCode,
    };
    return request('/orders', 'POST', payload, true, token, undefined, 'Không thể tạo đơn hàng');
  },

  getMyOrders(token?: string) {
    return request('/orders/my-orders', 'GET', undefined, true, token, undefined, 'Không thể tải lịch sử đơn hàng');
  },

  processPayment(orderId: string, method: string, amount: number, idempotencyKey: string) {
    const payload = { orderId, method, amount };
    const headers = { 'Idempotency-Key': idempotencyKey };
    return request('/payments/process', 'POST', payload, false, undefined, headers, 'Thanh toán không thành công');
  },

  getOrder(orderId: string) {
    return request(`/orders/${orderId}`, 'GET', undefined, false, undefined, undefined, 'Không tìm thấy thông tin đơn hàng');
  },

  cancelOrder(orderId: string, token?: string) {
    return request(`/orders/${orderId}/cancel`, 'PATCH', undefined, true, token, undefined, 'Không thể hủy đơn hàng');
  },

  getAllOrders(status?: string, token?: string) {
    let path = '/orders';
    if (status && status !== 'ALL') {
      path = `/orders?status=${encodeURIComponent(status)}`;
    }
    return request(path, 'GET', undefined, true, token, undefined, 'Không thể tải danh sách đơn hàng');
  },

  updateOrderStatus(orderId: string, status: string, token?: string) {
    return request(`/orders/${orderId}/status`, 'PATCH', { status }, true, token, undefined, 'Không thể cập nhật trạng thái đơn hàng');
  },

  getIngredients() {
    return request('/products/ingredients', 'GET', undefined, false, undefined, undefined, 'Không thể tải tồn kho nguyên liệu');
  },
};

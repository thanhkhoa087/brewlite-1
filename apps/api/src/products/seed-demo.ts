import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { INITIAL_PRODUCTS } from './products.service';
import {
  INITIAL_INGREDIENTS,
  INITIAL_RECIPES,
  calculateMaxSellableCups,
  calculateServerUnitPrice,
} from './inventory.data';

const prisma = new PrismaClient();

const DEMO_USERS = [
  {
    email: 'khach1@sgu.edu.vn',
    password: 'Customer@123',
    fullName: 'Nguyễn Minh Anh (SV SGU)',
    phoneNumber: '0901234567',
    role: 'CUSTOMER' as const,
    loyaltyPoints: 120,
  },
  {
    email: 'khach2@sgu.edu.vn',
    password: 'Customer@123',
    fullName: 'Trần Hoàng Nam (SV SGU)',
    phoneNumber: '0909876543',
    role: 'CUSTOMER' as const,
    loyaltyPoints: 45,
  },
  {
    email: 'barista@brewlite.vn',
    password: 'Barista@123',
    fullName: 'Nhân viên Barista SGU',
    phoneNumber: '0911000111',
    role: 'BARISTA' as const,
    loyaltyPoints: 0,
  },
  {
    email: 'manager@brewlite.vn',
    password: 'Manager@123',
    fullName: 'Quản lý Cửa hàng BrewLite',
    phoneNumber: '0911000222',
    role: 'MANAGER' as const,
    loyaltyPoints: 0,
  },
  {
    email: 'admin@brewlite.vn',
    password: 'Admin@123',
    fullName: 'Quản trị Hệ thống BrewLite',
    phoneNumber: '0911000999',
    role: 'ADMIN' as const,
    loyaltyPoints: 0,
  },
];

async function resetTransactionalData() {
  console.log('🔄 [--reset] Đang xóa dữ liệu đơn hàng & giao dịch cũ...');
  await prisma.loyaltyTransaction.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.idempotencyRecord.deleteMany();
}

async function main() {
  const shouldReset = process.argv.includes('--reset');

  if (shouldReset) {
    await resetTransactionalData();
  }

  // 1. Seed tài khoản cho đầy đủ 4 vai trò (CUSTOMER, BARISTA, MANAGER, ADMIN)
  console.log('1. Đang nạp tài khoản test (Customer, Barista, Manager, Admin)...');
  const userByEmail = new Map<string, { id: string; email: string }>();

  for (const account of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(account.password, 10);
    const saved = await prisma.user.upsert({
      where: { email: account.email },
      update: {
        passwordHash,
        fullName: account.fullName,
        phoneNumber: account.phoneNumber,
        role: account.role,
        loyaltyPoints: account.loyaltyPoints,
      },
      create: {
        email: account.email,
        passwordHash,
        fullName: account.fullName,
        phoneNumber: account.phoneNumber,
        role: account.role,
        loyaltyPoints: account.loyaltyPoints,
      },
    });
    userByEmail.set(account.email, saved);
  }

  // 2. Seed mã khuyến mãi SGUFREE
  console.log('2. Đang nạp mã khuyến mãi SGUFREE...');
  const promo = await prisma.promotion.upsert({
    where: { code: 'SGUFREE' },
    update: {
      description: 'Ưu đãi sinh viên SGU - Giảm trực tiếp 15.000đ',
      discountType: 'FIXED_AMOUNT',
      discountValue: 15000,
      minOrderAmount: 0,
      maxDiscountAmount: 15000,
      validTo: new Date('2027-12-31T23:59:59.000Z'),
      isActive: true,
    },
    create: {
      code: 'SGUFREE',
      description: 'Ưu đãi sinh viên SGU - Giảm trực tiếp 15.000đ',
      discountType: 'FIXED_AMOUNT',
      discountValue: 15000,
      minOrderAmount: 0,
      maxDiscountAmount: 15000,
      validTo: new Date('2027-12-31T23:59:59.000Z'),
      isActive: true,
    },
  });

  // 3. Seed 9 nguyên liệu thô (BOM) về định mức chuẩn
  console.log('3. Đang nạp 9 nguyên liệu thô về tồn kho chuẩn...');
  for (const ing of INITIAL_INGREDIENTS) {
    await prisma.ingredient.upsert({
      where: { id: ing.id },
      update: {
        name: ing.name,
        unit: ing.unit,
        stockQuantity: ing.stockQuantity,
      },
      create: {
        id: ing.id,
        name: ing.name,
        unit: ing.unit,
        stockQuantity: ing.stockQuantity,
      },
    });
  }

  // 4. Seed 6 sản phẩm & công thức BOM (ProductIngredient)
  console.log('4. Đang nạp 6 sản phẩm & công thức định lượng BOM...');
  const ingMap = new Map(INITIAL_INGREDIENTS.map((i) => [i.id, i]));
  const productMap = new Map(INITIAL_PRODUCTS.map((p) => [p.id, p]));

  for (const item of INITIAL_PRODUCTS) {
    const recipeDefs = INITIAL_RECIPES[item.id] || [];
    const maxCups = calculateMaxSellableCups(
      recipeDefs.map((r) => ({
        quantityRequired: r.quantityRequired,
        ingredient: ingMap.get(r.ingredientId),
      })),
      item.stock,
    );

    await prisma.product.upsert({
      where: { id: item.id },
      update: {
        name: item.name,
        description: item.description,
        category: item.category,
        basePrice: item.basePrice,
        imageUrl: item.imageUrl,
        stock: maxCups,
        isAvailable: maxCups > 0,
      },
      create: {
        id: item.id,
        name: item.name,
        description: item.description,
        category: item.category,
        basePrice: item.basePrice,
        imageUrl: item.imageUrl,
        stock: maxCups,
        isAvailable: maxCups > 0,
      },
    });

    for (const r of recipeDefs) {
      await prisma.productIngredient.upsert({
        where: {
          productId_ingredientId: {
            productId: item.id,
            ingredientId: r.ingredientId,
          },
        },
        update: { quantityRequired: r.quantityRequired },
        create: {
          productId: item.id,
          ingredientId: r.ingredientId,
          quantityRequired: r.quantityRequired,
        },
      });
    }
  }

  // 5. Seed 4 đơn hàng mẫu đủ mọi trạng thái (PENDING, PAID, PREPARING, COMPLETED)
  console.log('5. Đang nạp 4 đơn hàng mẫu sẵn sàng cho kịch bản demo...');
  const khach1 = userByEmail.get('khach1@sgu.edu.vn')!;
  const khach2 = userByEmail.get('khach2@sgu.edu.vn')!;

  const sampleOrders = [
    {
      orderCode: 'BWL-DEMO-001',
      userId: khach1.id,
      status: 'PENDING' as const,
      note: 'Đơn mẫu chờ thanh toán — dùng demo chức năng Hủy đơn hoàn kho ngay trên UI',
      discountAmount: 0,
      promotionId: null,
      items: [
        {
          productId: 'prod-001',
          size: 'M',
          sweetLevel: 70,
          iceLevel: 100,
          toppings: [] as string[],
          quantity: 2,
        },
      ],
      payment: null,
    },
    {
      orderCode: 'BWL-DEMO-002',
      userId: khach2.id,
      status: 'PAID' as const,
      note: 'Ít đá, để riêng trân châu (dùng demo Barista nhận pha chế)',
      discountAmount: 15000,
      promotionId: promo.id,
      items: [
        {
          productId: 'prod-002',
          size: 'L',
          sweetLevel: 50,
          iceLevel: 50,
          toppings: ['Trân châu hoàng kim mật ong'],
          quantity: 1,
        },
        {
          productId: 'prod-006',
          size: 'M',
          sweetLevel: 0,
          iceLevel: 0,
          toppings: [] as string[],
          quantity: 1,
        },
      ],
      payment: {
        method: 'MOMO' as const,
        status: 'COMPLETED' as const,
        transactionCode: 'TX-MOMO-DEMO002',
        idempotencyKey: 'idem-demo-002',
      },
    },
    {
      orderCode: 'BWL-DEMO-003',
      userId: khach1.id,
      status: 'PREPARING' as const,
      note: 'Giao tại quầy số 2 (dùng demo Barista bấm Hoàn thành món)',
      discountAmount: 0,
      promotionId: null,
      items: [
        {
          productId: 'prod-003',
          size: 'M',
          sweetLevel: 70,
          iceLevel: 100,
          toppings: ['Đào miếng giòn ngọt'],
          quantity: 1,
        },
      ],
      payment: {
        method: 'CREDIT_CARD' as const,
        status: 'COMPLETED' as const,
        transactionCode: 'TX-CARD-DEMO003',
        idempotencyKey: 'idem-demo-003',
      },
    },
    {
      orderCode: 'BWL-DEMO-004',
      userId: khach1.id,
      status: 'COMPLETED' as const,
      note: 'Đơn đã hoàn thành mẫu trong lịch sử khách hàng',
      discountAmount: 0,
      promotionId: null,
      items: [
        {
          productId: 'prod-004',
          size: 'S',
          sweetLevel: 100,
          iceLevel: 100,
          toppings: [] as string[],
          quantity: 1,
        },
      ],
      payment: {
        method: 'MOMO' as const,
        status: 'COMPLETED' as const,
        transactionCode: 'TX-MOMO-DEMO004',
        idempotencyKey: 'idem-demo-004',
      },
    },
  ];

  // Xóa trước 4 đơn demo cũ (nếu chạy lại seed:demo mà không dùng --reset) để tránh trùng unique
  const demoCodes = sampleOrders.map((o) => o.orderCode);
  const existingDemoOrders = await prisma.order.findMany({
    where: { orderCode: { in: demoCodes } },
    select: { id: true },
  });
  if (existingDemoOrders.length > 0) {
    const ids = existingDemoOrders.map((o) => o.id);
    await prisma.payment.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
  }

  for (const def of sampleOrders) {
    const computedItems = def.items.map((it) => {
      const prod = productMap.get(it.productId)!;
      const unitPrice = calculateServerUnitPrice(
        prod.basePrice,
        prod.category,
        it.size,
        it.toppings,
      );
      return {
        productId: it.productId,
        size: it.size,
        sweetLevel: it.sweetLevel,
        iceLevel: it.iceLevel,
        toppings: it.toppings,
        unitPrice,
        quantity: it.quantity,
        itemTotal: unitPrice * it.quantity,
      };
    });

    const subTotal = computedItems.reduce((sum, i) => sum + i.itemTotal, 0);
    const totalAmount = Math.max(0, subTotal - def.discountAmount);

    const createdOrder = await prisma.order.create({
      data: {
        orderCode: def.orderCode,
        userId: def.userId,
        subTotal,
        discountAmount: def.discountAmount,
        totalAmount,
        status: def.status,
        note: def.note,
        promotionId: def.promotionId,
        items: { create: computedItems },
      },
    });

    if (def.payment) {
      await prisma.payment.create({
        data: {
          orderId: createdOrder.id,
          amount: totalAmount,
          method: def.payment.method,
          status: def.payment.status,
          transactionCode: def.payment.transactionCode,
          idempotencyKey: def.payment.idempotencyKey,
          paidAt: new Date(),
        },
      });
    }

    // Trừ đúng lượng nguyên liệu đã tiêu thụ cho từng đơn mẫu để kho khớp 100%
    for (const it of def.items) {
      const recipes = INITIAL_RECIPES[it.productId] || [];
      for (const r of recipes) {
        await prisma.ingredient.update({
          where: { id: r.ingredientId },
          data: { stockQuantity: { decrement: r.quantityRequired * it.quantity } },
        });
      }
    }
  }

  console.log('\n✅ Nạp dữ liệu demo BrewLite hoàn tất!');
  console.log('   • Khách hàng 1: khach1@sgu.edu.vn / Customer@123 (có sẵn 3 đơn: PENDING, PREPARING, COMPLETED)');
  console.log('   • Khách hàng 2: khach2@sgu.edu.vn / Customer@123 (có sẵn 1 đơn: PAID)');
  console.log('   • Barista     : barista@brewlite.vn / Barista@123');
  console.log('   • Quản lý     : manager@brewlite.vn / Manager@123');
  console.log('   • Admin       : admin@brewlite.vn / Admin@123');
  console.log('   • Mã giảm giá : SGUFREE (-15.000đ)\n');
}

main()
  .catch((e) => {
    console.error('❌ Lỗi khi nạp dữ liệu demo:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

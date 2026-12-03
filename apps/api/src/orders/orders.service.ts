import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto, OrderItemDto } from './dto/create-order.dto';
import { calculateServerUnitPrice } from '../products/inventory.data';

interface StockNeed {
  needed: number;
  name: string;
}

interface ComputedOrderItem {
  productId: string;
  size: string;
  sweetLevel: number;
  iceLevel: number;
  toppings: string[];
  unitPrice: number;
  quantity: number;
  itemTotal: number;
}

const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['PAID', 'CANCELLED'],
  PAID: ['PREPARING', 'CANCELLED'],
  PREPARING: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const STAFF_ROLES = ['BARISTA', 'MANAGER', 'ADMIN'];
const PENDING_ORDER_TTL_MS = 15 * 60 * 1000; // Tự động hủy đơn PENDING sau 15 phút chưa thanh toán
const EXPIRE_SWEEP_INTERVAL_MS = 60 * 1000; // Quét định kỳ mỗi 1 phút

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrdersService.name);
  private expireTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV !== 'test') {
      this.expireTimer = setInterval(() => {
        this.cancelExpiredPendingOrders().catch((err) => {
          this.logger.warn(`Lỗi quét hủy đơn quá hạn 15 phút: ${err?.message || err}`);
        });
      }, EXPIRE_SWEEP_INTERVAL_MS);
      this.expireTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.expireTimer) {
      clearInterval(this.expireTimer);
      this.expireTimer = null;
    }
  }

  async create(userId: string, dto: CreateOrderDto, idempotencyKey?: string) {
    // Bước 1: Kiểm tra giỏ hàng và số lượng đầu vào
    this.validateOrderItems(dto.items);

    const normalizedKey = idempotencyKey ? idempotencyKey.trim() : '';
    const scopedKey = normalizedKey ? `order:${userId}:${normalizedKey}` : '';

    // Bước 2: Nếu client gửi Idempotency-Key đã tồn tại -> trả lại đơn hàng cũ, không tạo trùng
    if (scopedKey && this.prisma.idempotencyRecord?.findUnique) {
      const existingRecord = await this.prisma.idempotencyRecord.findUnique({
        where: { key: scopedKey },
      });
      if (existingRecord) {
        return JSON.parse(existingRecord.responseData);
      }
    }

    const orderCode = `BWL-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

    // Bước 3: Chạy toàn bộ quá trình tính giá + kiểm tra voucher + trừ kho BOM + tạo đơn + lưu IdempotencyRecord trong 1 Transaction ACID
    try {
      return await this.prisma.$transaction(async (tx) => {
        const prepared = await this.prepareOrderItemsAndNeeds(tx, dto.items);
        const { promotionId, discountAmount } = await this.resolvePromotionInTx(
          tx,
          dto.promotionCode,
          prepared.subTotal,
        );

        await this.deductIngredientsInTx(tx, prepared.ingredientNeeds);
        await this.deductSimpleProductsInTx(tx, prepared.productStockNeeds);

        const totalAmount = Math.max(0, prepared.subTotal - discountAmount);

        const createdOrder = await tx.order.create({
          data: {
            orderCode,
            userId,
            promotionId,
            subTotal: prepared.subTotal,
            discountAmount,
            totalAmount,
            status: 'PENDING',
            note: dto.note || null,
            items: {
              create: prepared.computedItems,
            },
          },
          include: {
            items: {
              include: {
                product: { select: { name: true, imageUrl: true } },
              },
            },
          },
        });

        if (scopedKey && tx.idempotencyRecord?.create) {
          await tx.idempotencyRecord.create({
            data: {
              key: scopedKey,
              responseData: JSON.stringify(createdOrder),
              statusCode: 201,
            },
          });
        }

        return createdOrder;
      });
    } catch (err: any) {
      // Nếu 2 request gửi đồng thời cùng 1 Idempotency-Key -> request sau gặp lỗi trùng khóa chính (P2002),
      // transaction của nó đã tự rollback nên chỉ cần trả lại kết quả đơn đã lưu từ request đầu.
      if (scopedKey && err?.code === 'P2002' && this.prisma.idempotencyRecord?.findUnique) {
        const savedRecord = await this.prisma.idempotencyRecord.findUnique({
          where: { key: scopedKey },
        });
        if (savedRecord) {
          return JSON.parse(savedRecord.responseData);
        }
      }
      throw err;
    }
  }

  /**
   * Nghiệp vụ hủy đơn hàng & hoàn lại định lượng nguyên liệu vào kho
   */
  async cancelOrder(orderId: string, requesterUserId?: string, requesterRole?: string) {
    const order = await this.findOne(orderId);
    const isStaff = STAFF_ROLES.includes(requesterRole || '');

    if (requesterUserId && !isStaff && order.userId !== requesterUserId) {
      throw new ForbiddenException('Bạn không có quyền hủy đơn hàng của người dùng khác');
    }

    if (order.status === 'CANCELLED') {
      throw new BadRequestException('Đơn hàng này đã được hủy trước đó');
    }

    if (order.status === 'COMPLETED') {
      throw new BadRequestException('Không thể hủy đơn hàng đã hoàn thành');
    }

    if (!isStaff) {
      if (order.status === 'PREPARING') {
        throw new BadRequestException(
          'Đơn hàng đang được pha chế, không thể hủy vào lúc này.',
        );
      }
      if (order.status !== 'PENDING' && order.status !== 'PAID') {
        throw new BadRequestException(
          `Không thể hủy đơn hàng ở trạng thái ${order.status}. Chỉ hỗ trợ hủy đơn ở trạng thái PENDING hoặc PAID.`,
        );
      }
    }

    const wasPaid = order.status === 'PAID';

    const cancelled = await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.updateMany({
        where: { id: orderId, status: order.status },
        data: { status: 'CANCELLED' },
      });

      if (res.count === 0) {
        throw new BadRequestException('Đơn hàng không còn ở trạng thái hợp lệ để hủy');
      }

      await this.restoreIngredientsInTx(tx, order.items || []);

      if (wasPaid && tx.payment?.updateMany) {
        await tx.payment.updateMany({
          where: { orderId, status: 'COMPLETED' },
          data: { status: 'REFUNDED' },
        });
      }

      return tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            include: {
              product: { select: { name: true, imageUrl: true } },
            },
          },
          payment: true,
        },
      });
    });

    const message = wasPaid
      ? 'Đã hủy đơn hàng và hoàn tiền thành công (PAID -> CANCELLED), đồng thời hoàn lại nguyên liệu vào kho.'
      : `Đã hủy đơn hàng thành công (${order.status} -> CANCELLED) và hoàn lại nguyên liệu vào kho.`;

    return {
      message,
      refunded: wasPaid,
      order: cancelled,
    };
  }

  /**
   * Barista/Manager/Admin: Lấy toàn bộ danh sách đơn hàng (hỗ trợ lọc theo trạng thái)
   */
  async findAll(status?: string) {
    const whereClause: any = {};
    if (status && status !== 'ALL') {
      whereClause.status = status;
    }

    return this.prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        items: {
          include: {
            product: { select: { name: true, imageUrl: true } },
          },
        },
        payment: true,
      },
    });
  }

  /**
   * Barista/Manager/Admin: Chuyển trạng thái đơn hàng theo State Machine hợp lệ
   */
  async transitionStatus(orderId: string, newStatus: string) {
    const order = await this.findOne(orderId);
    const currentStatus = order.status;

    if (currentStatus === newStatus) {
      return order;
    }

    const allowedNextStatuses = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
    if (!allowedNextStatuses.includes(newStatus)) {
      throw new BadRequestException(
        `Không thể chuyển trạng thái từ ${currentStatus} sang ${newStatus}`,
      );
    }

    if (newStatus === 'CANCELLED') {
      const res = await this.cancelOrder(orderId, undefined, 'BARISTA');
      return res.order;
    }

    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: newStatus as any },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        items: {
          include: {
            product: { select: { name: true, imageUrl: true } },
          },
        },
        payment: true,
      },
    });
  }

  async findOne(id: string, requesterUserId?: string, requesterRole?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: { select: { name: true, imageUrl: true } },
          },
        },
        payment: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Không tìm thấy đơn hàng mã ${id}`);
    }

    const isStaff = STAFF_ROLES.includes(requesterRole || '');
    if (requesterUserId && !isStaff && order.userId !== requesterUserId) {
      throw new ForbiddenException('Bạn không có quyền xem đơn hàng của người dùng khác');
    }

    return order;
  }

  async findByUser(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            product: { select: { name: true, imageUrl: true } },
          },
        },
        payment: true,
      },
    });
  }

  async updateStatus(id: string, status: any) {
    const existing = await this.prisma.order.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy đơn hàng ${id}`);
    }

    return this.prisma.order.update({
      where: { id },
      data: { status },
    });
  }

  async restoreStock(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order || !order.items || order.items.length === 0) {
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      await this.restoreIngredientsInTx(tx, order.items);
    });
  }

  /**
   * Tự động hủy các đơn hàng PENDING quá 15 phút chưa thanh toán và hoàn lại kho BOM
   */
  async cancelExpiredPendingOrders(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - PENDING_ORDER_TTL_MS);
    const expiredOrders = await this.prisma.order.findMany({
      where: {
        status: 'PENDING',
        createdAt: { lt: cutoff },
      },
      include: { items: true },
    });

    let cancelledCount = 0;
    for (const order of expiredOrders) {
      const didCancel = await this.prisma.$transaction(async (tx) => {
        const res = await tx.order.updateMany({
          where: { id: order.id, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
        if (res.count === 0) {
          return false;
        }
        await this.restoreIngredientsInTx(tx, order.items || []);
        return true;
      });

      if (didCancel) {
        cancelledCount += 1;
      }
    }

    if (cancelledCount > 0) {
      this.logger.log(`Đã tự động hủy ${cancelledCount} đơn PENDING quá hạn 15 phút và hoàn kho.`);
    }
    return cancelledCount;
  }

  // ==================== CÁC HÀM PHỤ TRỢ NỘI BỘ ====================

  private validateOrderItems(items: OrderItemDto[]) {
    if (!items || items.length === 0) {
      throw new BadRequestException('Giỏ hàng không được để trống');
    }

    for (const item of items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new BadRequestException('Số lượng sản phẩm phải là số nguyên lớn hơn 0');
      }
    }
  }

  private async prepareOrderItemsAndNeeds(tx: any, items: OrderItemDto[]) {
    let subTotal = 0;
    const computedItems: ComputedOrderItem[] = [];
    const ingredientNeeds = new Map<string, StockNeed>();
    const productStockNeeds = new Map<string, StockNeed>();

    for (const item of items) {
      const product = await tx.product.findUnique({
        where: { id: item.productId },
        include: {
          recipes: {
            include: { ingredient: true },
          },
        },
      });

      if (!product) {
        throw new NotFoundException(`Không tìm thấy sản phẩm có mã ${item.productId}`);
      }

      if (!product.isAvailable) {
        throw new BadRequestException(`Sản phẩm "${product.name}" hiện đang tạm ngừng bán`);
      }

      const size = item.size || 'M';
      const toppings = item.toppings || [];

      // Luôn tính lại đơn giá phía Server từ giá gốc trong DB (chống sửa giá)
      const serverUnitPrice = calculateServerUnitPrice(
        product.basePrice,
        product.category || '',
        size,
        toppings,
      );
      const itemTotal = serverUnitPrice * item.quantity;
      subTotal += itemTotal;

      computedItems.push({
        productId: item.productId,
        size,
        sweetLevel: item.sweetLevel ?? 100,
        iceLevel: item.iceLevel ?? 100,
        toppings,
        unitPrice: serverUnitPrice,
        quantity: item.quantity,
        itemTotal,
      });

      // Gom tổng định lượng nguyên liệu BOM cần dùng
      if (product.recipes && product.recipes.length > 0) {
        for (const recipe of product.recipes) {
          const reqAmount = recipe.quantityRequired * item.quantity;
          const current = ingredientNeeds.get(recipe.ingredientId);
          const ingName = recipe.ingredient?.name || recipe.ingredientId;
          const previousNeeded = current ? current.needed : 0;

          ingredientNeeds.set(recipe.ingredientId, {
            needed: previousNeeded + reqAmount,
            name: ingName,
          });
        }
      } else {
        const current = productStockNeeds.get(product.id);
        const previousNeeded = current ? current.needed : 0;
        productStockNeeds.set(product.id, {
          needed: previousNeeded + item.quantity,
          name: product.name,
        });
      }
    }

    return { subTotal, computedItems, ingredientNeeds, productStockNeeds };
  }

  private async deductIngredientsInTx(tx: any, ingredientNeeds: Map<string, StockNeed>) {
    // Sắp xếp ID nguyên liệu theo alphabet để tránh Deadlock khi nhiều người đặt cùng lúc
    const sortedIds = Array.from(ingredientNeeds.keys()).sort();

    for (const ingredientId of sortedIds) {
      const info = ingredientNeeds.get(ingredientId)!;
      const updated = await tx.ingredient.updateMany({
        where: {
          id: ingredientId,
          stockQuantity: { gte: info.needed },
        },
        data: {
          stockQuantity: { decrement: info.needed },
        },
      });

      if (updated.count === 0) {
        throw new ConflictException(
          `Nguyên liệu "${info.name}" không đủ định lượng để pha chế số lượng yêu cầu`,
        );
      }
    }
  }

  private async deductSimpleProductsInTx(tx: any, productStockNeeds: Map<string, StockNeed>) {
    const sortedIds = Array.from(productStockNeeds.keys()).sort();

    for (const productId of sortedIds) {
      const info = productStockNeeds.get(productId)!;
      if (tx.product?.updateMany) {
        const updated = await tx.product.updateMany({
          where: {
            id: productId,
            stock: { gte: info.needed },
          },
          data: {
            stock: { decrement: info.needed },
          },
        });
        if (updated.count === 0) {
          throw new ConflictException(`Sản phẩm "${info.name}" không đủ tồn kho`);
        }
      }
    }
  }

  private async resolvePromotionInTx(
    tx: any,
    promotionCode: string | undefined,
    subTotal: number,
  ): Promise<{ promotionId: string | null; discountAmount: number }> {
    const normalizedCode = promotionCode ? promotionCode.trim().toUpperCase() : '';
    if (!normalizedCode) {
      return { promotionId: null, discountAmount: 0 };
    }

    const promotion = await tx.promotion.findUnique({
      where: { code: normalizedCode },
    });

    if (!promotion) {
      throw new BadRequestException(`Mã khuyến mãi "${normalizedCode}" không tồn tại`);
    }

    if (!promotion.isActive) {
      throw new BadRequestException(`Mã khuyến mãi "${normalizedCode}" hiện đã ngừng áp dụng`);
    }

    const now = new Date();
    if (promotion.validFrom && now < new Date(promotion.validFrom)) {
      throw new BadRequestException(`Mã khuyến mãi "${normalizedCode}" chưa đến thời gian áp dụng`);
    }
    if (promotion.validTo && now > new Date(promotion.validTo)) {
      throw new BadRequestException(`Mã khuyến mãi "${normalizedCode}" đã hết hạn sử dụng`);
    }

    if (subTotal < promotion.minOrderAmount) {
      throw new BadRequestException(
        `Đơn hàng cần tối thiểu ${promotion.minOrderAmount.toLocaleString('vi-VN')}đ để áp dụng mã "${normalizedCode}"`,
      );
    }

    let discountAmount = 0;
    if (promotion.discountType === 'PERCENTAGE') {
      discountAmount = Math.round((subTotal * promotion.discountValue) / 100);
    } else {
      discountAmount = promotion.discountValue;
    }

    if (promotion.maxDiscountAmount != null && discountAmount > promotion.maxDiscountAmount) {
      discountAmount = promotion.maxDiscountAmount;
    }

    discountAmount = Math.min(subTotal, Math.max(0, discountAmount));
    return { promotionId: promotion.id, discountAmount };
  }

  async restoreIngredientsInTx(tx: any, items: any[]) {
    for (const item of items) {
      const product = await tx.product.findUnique({
        where: { id: item.productId },
        include: { recipes: true },
      });

      if (product?.recipes && product.recipes.length > 0) {
        for (const recipe of product.recipes) {
          await tx.ingredient.update({
            where: { id: recipe.ingredientId },
            data: { stockQuantity: { increment: recipe.quantityRequired * item.quantity } },
          });
        }
      } else if (tx.product?.update) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }
    }
  }
}

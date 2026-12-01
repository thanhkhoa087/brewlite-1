import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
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

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrderDto) {
    // Bước 1: Kiểm tra giỏ hàng và số lượng đầu vào
    this.validateOrderItems(dto.items);

    const orderCode = `BWL-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

    // Bước 2: Chạy toàn bộ quá trình tính giá + trừ kho BOM + tạo đơn trong 1 Transaction ACID
    return this.prisma.$transaction(async (tx) => {
      const prepared = await this.prepareOrderItemsAndNeeds(tx, dto.items);

      await this.deductIngredientsInTx(tx, prepared.ingredientNeeds);
      await this.deductSimpleProductsInTx(tx, prepared.productStockNeeds);

      let discountAmount = 0;
      const normalizedPromo = dto.promotionCode ? dto.promotionCode.trim().toUpperCase() : '';
      if (normalizedPromo === 'SGUFREE') {
        discountAmount = 15000;
      }
      const totalAmount = Math.max(0, prepared.subTotal - discountAmount);

      return tx.order.create({
        data: {
          orderCode,
          userId,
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
    });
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

    if (!isStaff && order.status !== 'PENDING') {
      throw new BadRequestException(
        `Không thể hủy đơn hàng ở trạng thái ${order.status}. Chỉ hỗ trợ hủy đơn ở trạng thái PENDING.`,
      );
    }

    const cancelled = await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.updateMany({
        where: { id: orderId, status: order.status },
        data: { status: 'CANCELLED' },
      });

      if (res.count === 0) {
        throw new BadRequestException('Đơn hàng không còn ở trạng thái hợp lệ để hủy');
      }

      await this.restoreIngredientsInTx(tx, order.items || []);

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

    return {
      message: `Đã hủy đơn hàng thành công (${order.status} -> CANCELLED) và hoàn lại nguyên liệu vào kho.`,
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

  async findOne(id: string) {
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

  private async restoreIngredientsInTx(tx: any, items: any[]) {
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

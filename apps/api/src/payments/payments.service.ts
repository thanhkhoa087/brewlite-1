import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { ProcessPaymentDto } from './dto/process-payment.dto';

const STAFF_ROLES = ['BARISTA', 'MANAGER', 'ADMIN'];

export interface PaymentResult {
  success: boolean;
  orderId: string;
  orderCode: string;
  status: string;
  amount?: number;
  method?: string;
  transactionCode?: string | null;
  paidAt?: string;
  isIdempotentReplay?: boolean;
  message: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
  ) {}

  async processPayment(
    dto: ProcessPaymentDto,
    idempotencyKey?: string,
    requesterUserId?: string,
    requesterRole?: string,
  ): Promise<PaymentResult> {
    const isStaff = STAFF_ROLES.includes(requesterRole || '');

    // Bước 1: Kiểm tra Idempotency-Key để chống trừ tiền 2 lần
    const replay = await this.findIdempotentReplay(idempotencyKey, requesterUserId, isStaff);
    if (replay) {
      return replay;
    }

    // Bước 2: Lấy đơn hàng, kiểm tra quyền sở hữu và trạng thái hợp lệ
    const order = await this.ordersService.findOne(dto.orderId);
    if (!order) {
      throw new NotFoundException(`Không tìm thấy đơn hàng ${dto.orderId}`);
    }

    if (requesterUserId && !isStaff && order.userId !== requesterUserId) {
      throw new ForbiddenException('Bạn không có quyền thanh toán đơn hàng của người dùng khác');
    }

    if (order.status === 'CANCELLED') {
      throw new BadRequestException('Đơn hàng đã bị hủy, vui lòng đặt lại đơn hàng mới');
    }

    if (order.status === 'PAID') {
      return {
        success: true,
        orderId: order.id,
        orderCode: order.orderCode || 'BWL-LIVE',
        status: 'PAID',
        message: 'Đơn hàng này đã được thanh toán hoàn tất',
      };
    }

    if (order.status !== 'PENDING') {
      throw new BadRequestException(
        `Đơn hàng đang ở trạng thái ${order.status}, không thể xử lý thanh toán lại`,
      );
    }

    // Luôn tính theo tổng tiền phía Server (không tin số tiền Client gửi lên)
    const chargeAmount = typeof order.totalAmount === 'number' ? order.totalAmount : dto.amount;

    // Bước 3: Nhánh mô phỏng thanh toán thất bại (số dư không đủ)
    if (dto.simulateScenario === 'INSUFFICIENT_FUNDS') {
      await this.handleInsufficientFunds(order, dto, chargeAmount);
    }

    // Bước 4: Nhánh thanh toán thành công
    return this.completePayment(order, dto, chargeAmount, idempotencyKey);
  }

  private async findIdempotentReplay(
    idempotencyKey?: string,
    requesterUserId?: string,
    isStaff = false,
  ) {
    if (!idempotencyKey) {
      return null;
    }

    const existingPayment = await this.prisma.payment.findUnique({
      where: { idempotencyKey },
      include: { order: true },
    });

    if (!existingPayment || existingPayment.status !== 'COMPLETED') {
      return null;
    }

    if (
      requesterUserId &&
      !isStaff &&
      existingPayment.order?.userId &&
      existingPayment.order.userId !== requesterUserId
    ) {
      throw new ForbiddenException('Bạn không có quyền truy cập giao dịch của người dùng khác');
    }

    const paidAtIso = existingPayment.paidAt
      ? existingPayment.paidAt.toISOString()
      : existingPayment.createdAt.toISOString();

    return {
      success: true,
      orderId: existingPayment.orderId,
      orderCode: existingPayment.order?.orderCode || 'BWL-LIVE',
      status: 'PAID',
      amount: existingPayment.amount,
      method: existingPayment.method,
      transactionCode: existingPayment.transactionCode,
      paidAt: paidAtIso,
      isIdempotentReplay: true,
      message: 'Giao dịch đã được ghi nhận trước đó (Idempotent response)',
    };
  }

  private async handleInsufficientFunds(order: any, dto: ProcessPaymentDto, chargeAmount: number) {
    const transactionCode = `TX-FAIL-${Date.now()}`;

    await this.prisma.$transaction(async (tx) => {
      const currentOrder = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!currentOrder || currentOrder.status !== 'PENDING') {
        throw new BadRequestException('Đơn hàng không còn ở trạng thái chờ thanh toán');
      }

      // Giữ nguyên đơn ở trạng thái PENDING (không hủy, không hoàn kho ngay)
      // Chỉ ghi nhận Payment là FAILED để khách có thể thử thanh toán lại trên cùng đơn hàng
      const failedPaymentData = {
        amount: chargeAmount,
        method: dto.method as any,
        status: 'FAILED' as const,
        transactionCode,
        idempotencyKey: null,
        paidAt: null,
      };

      await tx.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          ...failedPaymentData,
        },
        update: failedPaymentData,
      });
    });

    throw new BadRequestException('Số dư tài khoản không đủ để thanh toán');
  }

  private async completePayment(
    order: any,
    dto: ProcessPaymentDto,
    chargeAmount: number,
    idempotencyKey?: string,
  ) {
    const transactionCode = `TX-${dto.method}-${Date.now()}`;
    const paidAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: 'PENDING' },
        data: { status: 'PAID' },
      });

      if (updated.count === 0) {
        throw new BadRequestException('Đơn hàng không còn ở trạng thái chờ thanh toán');
      }

      const completedPaymentData = {
        amount: chargeAmount,
        method: dto.method as any,
        status: 'COMPLETED' as const,
        transactionCode,
        idempotencyKey: idempotencyKey || null,
        paidAt,
      };

      await tx.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          ...completedPaymentData,
        },
        update: completedPaymentData,
      });
    });

    return {
      success: true,
      orderId: order.id,
      orderCode: order.orderCode || 'BWL-LIVE',
      status: 'PAID',
      amount: chargeAmount,
      method: dto.method,
      transactionCode,
      paidAt: paidAt.toISOString(),
      message: 'Thanh toán thành công! Đơn hàng đang được chuẩn bị.',
    };
  }
}

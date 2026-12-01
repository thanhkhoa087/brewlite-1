import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { ProcessPaymentDto } from './dto/process-payment.dto';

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

  async processPayment(dto: ProcessPaymentDto, idempotencyKey?: string): Promise<PaymentResult> {
    // Bước 1: Kiểm tra Idempotency-Key để chống trừ tiền 2 lần
    const replay = await this.findIdempotentReplay(idempotencyKey);
    if (replay) {
      return replay;
    }

    // Bước 2: Lấy đơn hàng và kiểm tra trạng thái hợp lệ
    const order = await this.ordersService.findOne(dto.orderId);
    if (!order) {
      throw new NotFoundException(`Không tìm thấy đơn hàng ${dto.orderId}`);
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

  private async findIdempotentReplay(idempotencyKey?: string) {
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
    await this.ordersService.updateStatus(order.id, 'CANCELLED');
    if (this.ordersService.restoreStock) {
      await this.ordersService.restoreStock(order.id);
    }

    await this.prisma.payment.create({
      data: {
        orderId: order.id,
        amount: chargeAmount,
        method: dto.method as any,
        status: 'FAILED',
        transactionCode: `TX-FAIL-${Date.now()}`,
        idempotencyKey: null,
      },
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

    await this.ordersService.updateStatus(order.id, 'PAID');

    await this.prisma.payment.create({
      data: {
        orderId: order.id,
        amount: chargeAmount,
        method: dto.method as any,
        status: 'COMPLETED',
        transactionCode,
        idempotencyKey: idempotencyKey || null,
        paidAt,
      },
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

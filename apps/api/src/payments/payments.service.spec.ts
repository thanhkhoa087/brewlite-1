import { Test, TestingModule } from '@nestjs/testing';
import { PaymentsService } from './payments.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

describe('PaymentsService (Unit Test - INT-T02, INT-T03, Security & Atomic Tx)', () => {
  let service: PaymentsService;
  let ordersService: {
    findOne: jest.Mock;
    restoreIngredientsInTx: jest.Mock;
  };
  let prismaMock: any;
  let mockOrder: any;
  let paymentsDb: Map<string, any>;

  beforeEach(async () => {
    paymentsDb = new Map<string, any>();
    mockOrder = {
      id: 'ord_test_999',
      orderCode: 'BWL-999',
      userId: 'usr-owner',
      status: 'PENDING',
      totalAmount: 65000,
      items: [{ productId: 'prod-001', quantity: 2 }],
    };

    ordersService = {
      findOne: jest.fn().mockImplementation(() => Promise.resolve(mockOrder)),
      restoreIngredientsInTx: jest.fn().mockResolvedValue(undefined),
    };

    prismaMock = {
      $transaction: jest.fn().mockImplementation(async (cb) => cb(prismaMock)),
      order: {
        findUnique: jest.fn().mockImplementation(({ where }) => {
          if (where.id === mockOrder.id) {
            return Promise.resolve({ ...mockOrder });
          }
          return Promise.resolve(null);
        }),
        updateMany: jest.fn().mockImplementation(({ where, data }) => {
          if (where.id !== mockOrder.id || (where.status && mockOrder.status !== where.status)) {
            return Promise.resolve({ count: 0 });
          }
          mockOrder.status = data.status;
          return Promise.resolve({ count: 1 });
        }),
      },
      payment: {
        findUnique: jest.fn().mockImplementation(({ where }) => {
          if (where?.idempotencyKey && paymentsDb.has(where.idempotencyKey)) {
            return Promise.resolve(paymentsDb.get(where.idempotencyKey));
          }
          return Promise.resolve(null);
        }),
        upsert: jest.fn().mockImplementation(({ create, update }) => {
          const payload = mockOrder.payment ? { ...mockOrder.payment, ...update } : { id: 'pay_123', createdAt: new Date(), ...create };
          mockOrder.payment = payload;
          const rec = { ...payload, order: mockOrder };
          if (payload.idempotencyKey) {
            paymentsDb.set(payload.idempotencyKey, rec);
          }
          return Promise.resolve(rec);
        }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: OrdersService,
          useValue: ordersService,
        },
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  it('FR-06 / INT-T02: should process payment atomically and transition order status to PAID', async () => {
    const res = await service.processPayment(
      {
        orderId: 'ord_test_999',
        method: 'MOMO',
        amount: 65000,
      },
      undefined,
      'usr-owner',
      'CUSTOMER',
    );

    expect(res.success).toBe(true);
    expect(res.status).toBe('PAID');
    expect(res).toHaveProperty('transactionCode');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord_test_999', status: 'PENDING' },
      data: { status: 'PAID' },
    });
    expect(mockOrder.status).toBe('PAID');
  });

  it('NFR-06 / INT-T03: should prevent double-spending when client retries with same Idempotency-Key', async () => {
    const key = 'idem_unique_key_uuid_1';
    const firstCall = await service.processPayment(
      { orderId: 'ord_test_999', method: 'MOMO', amount: 65000 },
      key,
      'usr-owner',
      'CUSTOMER',
    );

    const secondCall = await service.processPayment(
      { orderId: 'ord_test_999', method: 'MOMO', amount: 65000 },
      key,
      'usr-owner',
      'CUSTOMER',
    );

    expect(secondCall.isIdempotentReplay).toBe(true);
    expect(secondCall.transactionCode).toBe(firstCall.transactionCode);
    expect(prismaMock.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('FR-06 (Exception E3): should record FAILED payment, keep order PENDING without restoring stock, and allow retry to PAID', async () => {
    await expect(
      service.processPayment(
        {
          orderId: 'ord_test_999',
          method: 'CREDIT_CARD',
          amount: 65000,
          simulateScenario: 'INSUFFICIENT_FUNDS',
        },
        'idem_fail_1',
        'usr-owner',
        'CUSTOMER',
      ),
    ).rejects.toThrow(BadRequestException);

    // Order stays PENDING, stock is NOT restored, payment is recorded as FAILED
    expect(mockOrder.status).toBe('PENDING');
    expect(mockOrder.payment.status).toBe('FAILED');
    expect(ordersService.restoreIngredientsInTx).not.toHaveBeenCalled();

    // Retry payment on the exact same PENDING order with new Idempotency-Key -> PAID
    const retryRes = await service.processPayment(
      {
        orderId: 'ord_test_999',
        method: 'MOMO',
        amount: 65000,
      },
      'idem_retry_2',
      'usr-owner',
      'CUSTOMER',
    );
    expect(retryRes.success).toBe(true);
    expect(retryRes.status).toBe('PAID');
    expect(mockOrder.status).toBe('PAID');
    expect(mockOrder.payment.status).toBe('COMPLETED');
  });

  it('SEC-OWNERSHIP: should reject customer paying another user order (403) while allowing staff', async () => {
    await expect(
      service.processPayment(
        { orderId: 'ord_test_999', method: 'MOMO', amount: 65000 },
        undefined,
        'usr-other',
        'CUSTOMER',
      ),
    ).rejects.toThrow(ForbiddenException);

    const staffRes = await service.processPayment(
      { orderId: 'ord_test_999', method: 'MOMO', amount: 65000 },
      undefined,
      'staff-1',
      'BARISTA',
    );
    expect(staffRes.status).toBe('PAID');
  });

  it('ATOMIC-GUARD: should abort payment if order is no longer PENDING when updateMany executes', async () => {
    prismaMock.order.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.processPayment(
        {
          orderId: 'ord_test_999',
          method: 'MOMO',
          amount: 65000,
        },
        undefined,
        'usr-owner',
        'CUSTOMER',
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prismaMock.payment.upsert).not.toHaveBeenCalled();
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { INITIAL_PRODUCTS } from '../src/products/products.service';
import { INITIAL_INGREDIENTS, INITIAL_RECIPES } from '../src/products/inventory.data';

describe('BrewLite API Integration Tests (Price Security, BOM, Concurrency, Cancel & Idempotency)', () => {
  let app: INestApplication;
  let tokenUserA: string;
  let tokenUserB: string;
  let createdOrderId: string;

  const users = new Map<string, any>();
  const products = new Map<string, any>();
  const ingredients = new Map<string, any>();
  const promotions = new Map<string, any>([
    [
      'SGUFREE',
      {
        id: 'promo-sgufree',
        code: 'SGUFREE',
        discountType: 'FIXED_AMOUNT',
        discountValue: 15000,
        minOrderAmount: 0,
        maxDiscountAmount: 15000,
        validFrom: new Date('2024-01-01T00:00:00.000Z'),
        validTo: new Date('2030-12-31T23:59:59.000Z'),
        isActive: true,
      },
    ],
  ]);
  const orders = new Map<string, any>();
  const payments = new Map<string, any>();

  const buildMockPrisma = () => {
    let txQueue: Promise<any> = Promise.resolve();
    const prismaMock: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: jest.fn().mockImplementation((cb) => {
        const run = async () => {
          const snapshot = new Map(
            Array.from(ingredients.entries()).map(([k, v]) => [k, { ...v }]),
          );
          try {
            return await cb(prismaMock);
          } catch (err) {
            ingredients.clear();
            snapshot.forEach((v, k) => ingredients.set(k, v));
            throw err;
          }
        };
        const next = txQueue.then(run, run);
        txQueue = next.catch(() => undefined);
        return next;
      }),
      user: {
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.email ? users.get(where.email) || null : null),
        ),
        create: jest.fn().mockImplementation(({ data }) => {
          const user = { id: `usr_${users.size + 1}`, role: 'CUSTOMER', ...data };
          users.set(user.email, user);
          return Promise.resolve(user);
        }),
      },
      ingredient: {
        findMany: jest.fn().mockImplementation(() => Promise.resolve(Array.from(ingredients.values()))),
        updateMany: jest.fn().mockImplementation(({ where, data }) => {
          const ing = ingredients.get(where.id);
          if (!ing) return Promise.resolve({ count: 0 });
          if (where.stockQuantity?.gte !== undefined && ing.stockQuantity < where.stockQuantity.gte) {
            return Promise.resolve({ count: 0 });
          }
          if (data.stockQuantity?.decrement) ing.stockQuantity -= data.stockQuantity.decrement;
          return Promise.resolve({ count: 1 });
        }),
        update: jest.fn().mockImplementation(({ where, data }) => {
          const ing = ingredients.get(where.id);
          if (ing && data.stockQuantity?.increment) ing.stockQuantity += data.stockQuantity.increment;
          return Promise.resolve(ing);
        }),
      },
      product: {
        findMany: jest.fn().mockImplementation(({ where } = {}) => {
          const all = Array.from(products.values()).map((p) => ({
            ...p,
            recipes: (INITIAL_RECIPES[p.id] || []).map((r) => ({
              ...r,
              ingredient: ingredients.get(r.ingredientId),
            })),
          }));
          return Promise.resolve(
            where?.category ? all.filter((p) => p.category === where.category) : all,
          );
        }),
        findUnique: jest.fn().mockImplementation(({ where }) => {
          const p = products.get(where.id);
          if (!p) return Promise.resolve(null);
          return Promise.resolve({
            ...p,
            recipes: (INITIAL_RECIPES[p.id] || []).map((r) => ({
              ...r,
              ingredient: ingredients.get(r.ingredientId),
            })),
          });
        }),
      },
      promotion: {
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where?.code ? promotions.get(where.code) || null : null),
        ),
      },
      order: {
        create: jest.fn().mockImplementation(({ data }) => {
          const id = `ord_${orders.size + 1}`;
          const rec = {
            id,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
            items: data.items?.create || [],
          };
          orders.set(id, rec);
          return Promise.resolve(rec);
        }),
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(orders.get(where.id) || null),
        ),
        findMany: jest.fn().mockImplementation(({ where } = {}) => {
          let list = Array.from(orders.values());
          if (where?.userId) list = list.filter((o) => o.userId === where.userId);
          if (where?.status) list = list.filter((o) => o.status === where.status);
          return Promise.resolve(list);
        }),
        updateMany: jest.fn().mockImplementation(({ where, data }) => {
          const rec = orders.get(where.id);
          if (!rec || (where.status && rec.status !== where.status)) {
            return Promise.resolve({ count: 0 });
          }
          Object.assign(rec, data);
          return Promise.resolve({ count: 1 });
        }),
        update: jest.fn().mockImplementation(({ where, data }) => {
          const rec = orders.get(where.id);
          if (!rec) throw new Error('Not found');
          Object.assign(rec, data);
          return Promise.resolve(rec);
        }),
      },
      payment: {
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where?.idempotencyKey ? payments.get(where.idempotencyKey) || null : null),
        ),
        create: jest.fn().mockImplementation(({ data }) => {
          const orderRec = orders.get(data.orderId);
          const paymentCore = {
            id: `pay_${payments.size + 1}`,
            createdAt: new Date(),
            ...data,
          };
          const rec = {
            ...paymentCore,
            order: orderRec,
          };
          if (orderRec) {
            orderRec.payment = paymentCore;
          }
          if (data.idempotencyKey) payments.set(data.idempotencyKey, rec);
          return Promise.resolve(rec);
        }),
        upsert: jest.fn().mockImplementation(({ where, create, update }) => {
          const orderRec = orders.get(where.orderId);
          const paymentCore = orderRec?.payment
            ? { ...orderRec.payment, ...update }
            : { id: `pay_${payments.size + 1}`, createdAt: new Date(), ...create };
          const rec = { ...paymentCore, order: orderRec };
          if (orderRec) {
            orderRec.payment = paymentCore;
          }
          if (paymentCore.idempotencyKey) payments.set(paymentCore.idempotencyKey, rec);
          return Promise.resolve(rec);
        }),
        updateMany: jest.fn().mockImplementation(({ where, data }) => {
          const orderRec = orders.get(where.orderId);
          if (orderRec?.payment && (!where.status || orderRec.payment.status === where.status)) {
            Object.assign(orderRec.payment, data);
            return Promise.resolve({ count: 1 });
          }
          return Promise.resolve({ count: 0 });
        }),
      },
    };
    return prismaMock;
  };

  beforeAll(async () => {
    INITIAL_PRODUCTS.forEach((p) => products.set(p.id, { ...p }));
    INITIAL_INGREDIENTS.forEach((i) => ingredients.set(i.id, { ...i }));

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(buildMockPrisma())
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('NFR-04 / SMK-T01: GET /health should return HTTP 200 ok', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('FR-01 & BOM: GET /api/products & /api/products/ingredients compute sellable cups from raw stock', async () => {
    const res = await request(app.getHttpServer()).get('/api/products').expect(200);
    expect(res.body.length).toBeGreaterThanOrEqual(6);
    const coffee = res.body.find((p: any) => p.id === 'prod-001');
    expect(coffee.stock).toBe(50); // 500g / 10g = 50 cups

    const ingRes = await request(app.getHttpServer()).get('/api/products/ingredients').expect(200);
    expect(ingRes.body.length).toBe(INITIAL_INGREDIENTS.length);
  });

  it('FR-04: Register User A & User B to obtain JWT tokens', async () => {
    const regA = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'userA@sgu.edu.vn', password: 'Password123', fullName: 'User A' })
      .expect(201);
    tokenUserA = regA.body.accessToken;

    const regB = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'userB@sgu.edu.vn', password: 'Password123', fullName: 'User B' })
      .expect(201);
    tokenUserB = regB.body.accessToken;
  });

  it('NFR-02 / SEC-T01: POST /api/orders without JWT returns 401 Unauthorized', async () => {
    await request(app.getHttpServer())
      .post('/api/orders')
      .send({ items: [{ productId: 'prod-001', quantity: 1 }] })
      .expect(401);
  });

  it('SEC-PRICE / INT-T01: POST /api/orders ignores tampered client unitPrice and deducts raw ingredients', async () => {
    const beforeCoffee = ingredients.get('ing-coffee').stockQuantity;

    // Client attempts price tampering: sends unitPrice: 1000 instead of 29,000 + 6,000 (Size M) = 35,000
    const res = await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({
        items: [{ productId: 'prod-001', unitPrice: 1000, quantity: 2, size: 'M' }],
        promotionCode: 'SGUFREE',
      })
      .expect(201);

    expect(res.body.status).toBe('PENDING');
    expect(res.body.subTotal).toBe(70000); // 35,000 * 2 (server price!)
    expect(res.body.discountAmount).toBe(15000);
    expect(res.body.totalAmount).toBe(55000);
    expect(res.body.promotionId).toBe('promo-sgufree');
    expect(ingredients.get('ing-coffee').stockQuantity).toBe(beforeCoffee - 20);
    createdOrderId = res.body.id;

    // Security: GET /api/orders/:id requires JWT and blocks non-owner customer
    await request(app.getHttpServer()).get(`/api/orders/${createdOrderId}`).expect(401);
    await request(app.getHttpServer())
      .get(`/api/orders/${createdOrderId}`)
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/orders/${createdOrderId}`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(200);
  });

  it('CANCEL (PENDING -> CANCELLED): PATCH /api/orders/:id/cancel cancels order & restores ingredients', async () => {
    const orderToCancel = await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ items: [{ productId: 'prod-001', quantity: 2, size: 'S' }] })
      .expect(201);

    const coffeeAfterOrder = ingredients.get('ing-coffee').stockQuantity;

    const cancelRes = await request(app.getHttpServer())
      .patch(`/api/orders/${orderToCancel.body.id}/cancel`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(200);

    expect(cancelRes.body.order.status).toBe('CANCELLED');
    expect(ingredients.get('ing-coffee').stockQuantity).toBe(coffeeAfterOrder + 20);

    // Paying a cancelled order must be rejected
    await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ orderId: orderToCancel.body.id, method: 'MOMO', amount: 58000 })
      .expect(400);
  });

  it('FR-06 / INT-T02 & INT-T03: POST /api/payments/process enforces JWT/ownership, pays once and replays on same Idempotency-Key', async () => {
    const idemKey = 'idem-integration-uuid-001';

    // Without JWT -> 401; other customer -> 403
    await request(app.getHttpServer())
      .post('/api/payments/process')
      .send({ orderId: createdOrderId, method: 'MOMO', amount: 55000 })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ orderId: createdOrderId, method: 'MOMO', amount: 55000 })
      .expect(403);

    const first = await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .set('Idempotency-Key', idemKey)
      .send({ orderId: createdOrderId, method: 'MOMO', amount: 1 }) // tampered amount also ignored!
      .expect(200);

    expect(first.body.status).toBe('PAID');
    expect(first.body.amount).toBe(55000);

    const replay = await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .set('Idempotency-Key', idemKey)
      .send({ orderId: createdOrderId, method: 'MOMO', amount: 55000 })
      .expect(200);

    expect(replay.body.isIdempotentReplay).toBe(true);
    expect(replay.body.transactionCode).toBe(first.body.transactionCode);
  });

  it('OVERSELL & CONCURRENCY: 11 > 10 returns 409; User A & User B concurrently buying last 2 cups -> 1x 201, 1x 409', async () => {
    // Set coffee to 100g = max 10 cups
    ingredients.get('ing-coffee').stockQuantity = 100;
    await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ items: [{ productId: 'prod-001', quantity: 11, size: 'S' }] })
      .expect(409);

    // Set coffee to 20g = last 2 cups
    ingredients.get('ing-coffee').stockQuantity = 20;
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${tokenUserA}`)
        .send({ items: [{ productId: 'prod-001', quantity: 2, size: 'S' }] }),
      request(app.getHttpServer())
        .post('/api/orders')
        .set('Authorization', `Bearer ${tokenUserB}`)
        .send({ items: [{ productId: 'prod-001', quantity: 2, size: 'S' }] }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(ingredients.get('ing-coffee').stockQuantity).toBe(0);
  });

  it('BARISTA RBAC: CUSTOMER is blocked (403); BARISTA lists orders and transitions PAID -> PREPARING -> COMPLETED', async () => {
    // Customer cannot access staff order list or update status
    await request(app.getHttpServer())
      .get('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/orders/${createdOrderId}/status`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ status: 'PREPARING' })
      .expect(403);

    // Promote userB to BARISTA and re-login to obtain BARISTA JWT
    const userB = users.get('userB@sgu.edu.vn');
    userB.role = 'BARISTA';
    const loginBarista = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'userB@sgu.edu.vn', password: 'Password123' })
      .expect(200);
    const baristaToken = loginBarista.body.accessToken;

    const allOrders = await request(app.getHttpServer())
      .get('/api/orders')
      .set('Authorization', `Bearer ${baristaToken}`)
      .expect(200);
    expect(allOrders.body.length).toBeGreaterThanOrEqual(1);

    const prepRes = await request(app.getHttpServer())
      .patch(`/api/orders/${createdOrderId}/status`)
      .set('Authorization', `Bearer ${baristaToken}`)
      .send({ status: 'PREPARING' })
      .expect(200);
    expect(prepRes.body.status).toBe('PREPARING');

    // Customer cannot cancel once order is PREPARING
    await request(app.getHttpServer())
      .patch(`/api/orders/${createdOrderId}/cancel`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(400);

    const doneRes = await request(app.getHttpServer())
      .patch(`/api/orders/${createdOrderId}/status`)
      .set('Authorization', `Bearer ${baristaToken}`)
      .send({ status: 'COMPLETED' })
      .expect(200);
    expect(doneRes.body.status).toBe('COMPLETED');

    // Payment failed (INSUFFICIENT_FUNDS) keeps order PENDING & allows retry on same order -> PAID
    ingredients.get('ing-coffee').stockQuantity = 100;
    const retryOrder = await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ items: [{ productId: 'prod-001', quantity: 1, size: 'S' }] })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .set('Idempotency-Key', 'idem-fail-int-1')
      .send({
        orderId: retryOrder.body.id,
        method: 'CREDIT_CARD',
        amount: 29000,
        simulateScenario: 'INSUFFICIENT_FUNDS',
      })
      .expect(400);

    const afterFail = await request(app.getHttpServer())
      .get(`/api/orders/${retryOrder.body.id}`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(200);
    expect(afterFail.body.status).toBe('PENDING');
    expect(afterFail.body.payment.status).toBe('FAILED');

    const retryPaid = await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .set('Idempotency-Key', 'idem-retry-int-2')
      .send({
        orderId: retryOrder.body.id,
        method: 'MOMO',
        amount: 29000,
      })
      .expect(200);
    expect(retryPaid.body.status).toBe('PAID');

    // Customer CAN cancel a PAID order -> CANCELLED, REFUNDED, BOM restored, removed from PAID queue
    ingredients.get('ing-coffee').stockQuantity = 100;
    const paidOrder = await request(app.getHttpServer())
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ items: [{ productId: 'prod-001', quantity: 2, size: 'S' }] })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/payments/process')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ orderId: paidOrder.body.id, method: 'MOMO', amount: 58000 })
      .expect(200);

    const cancelPaidRes = await request(app.getHttpServer())
      .patch(`/api/orders/${paidOrder.body.id}/cancel`)
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(200);

    expect(cancelPaidRes.body.order.status).toBe('CANCELLED');
    expect(cancelPaidRes.body.order.payment.status).toBe('REFUNDED');
    expect(ingredients.get('ing-coffee').stockQuantity).toBe(100);

    const kdsPaid = await request(app.getHttpServer())
      .get('/api/orders?status=PAID')
      .set('Authorization', `Bearer ${baristaToken}`)
      .expect(200);
    expect(kdsPaid.body.some((o: any) => o.id === paidOrder.body.id)).toBe(false);
  });
});

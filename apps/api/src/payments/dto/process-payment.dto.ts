import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class ProcessPaymentDto {
  @IsString()
  @IsNotEmpty({ message: 'Mã đơn hàng không được để trống' })
  orderId: string;

  @IsString()
  @IsNotEmpty({ message: 'Phương thức thanh toán không được để trống' })
  @IsIn(['CASH', 'MOMO', 'VNPAY', 'CREDIT_CARD'], {
    message: 'Phương thức thanh toán phải là CASH, MOMO, VNPAY hoặc CREDIT_CARD',
  })
  method: string; // CASH, MOMO, VNPAY, CREDIT_CARD

  @IsNumber()
  @Min(0, { message: 'Số tiền thanh toán không được nhỏ hơn 0' })
  amount: number;

  @IsString()
  @IsOptional()
  @IsIn(['SUCCESS', 'INSUFFICIENT_FUNDS', 'GATEWAY_TIMEOUT'], {
    message: 'Kịch bản mô phỏng không hợp lệ',
  })
  simulateScenario?: 'SUCCESS' | 'INSUFFICIENT_FUNDS' | 'GATEWAY_TIMEOUT';
}

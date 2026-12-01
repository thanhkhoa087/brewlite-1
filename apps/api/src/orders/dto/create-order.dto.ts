import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsOptional()
  @IsIn(['S', 'M', 'L'], { message: 'Kích cỡ (size) chỉ chấp nhận S, M hoặc L' })
  size?: string; // S, M, L

  @IsNumber()
  @IsOptional()
  @Min(0, { message: 'Mức đường phải từ 0% đến 100%' })
  @Max(100, { message: 'Mức đường phải từ 0% đến 100%' })
  sweetLevel?: number; // 0, 50, 70, 100

  @IsNumber()
  @IsOptional()
  @Min(0, { message: 'Mức đá phải từ 0% đến 100%' })
  @Max(100, { message: 'Mức đá phải từ 0% đến 100%' })
  iceLevel?: number; // 0, 50, 100

  @IsArray()
  @IsOptional()
  @IsString({ each: true, message: 'Mỗi topping phải là chuỗi văn bản' })
  toppings?: string[];

  /**
   * Optional client hint ONLY — server ALWAYS ignores this and computes price
   * from Database product.basePrice + server size/topping catalog (anti price tampering).
   */
  @IsNumber()
  @IsOptional()
  unitPrice?: number;

  @IsInt()
  @Min(1, { message: 'Số lượng sản phẩm phải lớn hơn hoặc bằng 1' })
  quantity: number;
}

export class CreateOrderDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Giỏ hàng không được để trống' })
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsString()
  @IsOptional()
  note?: string;

  @IsString()
  @IsOptional()
  promotionCode?: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { UPLOAD_PART_SIZE_BYTES } from '../videos.constants';

export class UploadPlanDto {
  @ApiProperty({ example: UPLOAD_PART_SIZE_BYTES })
  part_size: number;

  @ApiProperty({ example: 4 })
  part_count: number;
}

export class CreatedVideoResponseDto {
  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  public_id: string;

  @ApiProperty({ example: 'My trip' })
  title: string;

  @ApiProperty({ example: 'draft' })
  status: string;

  @ApiProperty({ type: UploadPlanDto })
  upload: UploadPlanDto;
}

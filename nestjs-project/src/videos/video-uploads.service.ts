import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ChannelsService } from '../channels/channels.service';
import { ChannelNotFoundException } from '../common/exceptions/domain.exception';
import { StorageService } from '../storage/storage.service';
import { CreateVideoDto } from './dto/create-video.dto';
import { CreatedVideoResponseDto } from './dto/video-upload-response.dto';
import { countUploadParts } from './upload-parts.util';
import { UPLOAD_PART_SIZE_BYTES, videoStorageKeys } from './videos.constants';
import { VideosService } from './videos.service';

@Injectable()
export class VideoUploadsService {
  constructor(
    private readonly channelsService: ChannelsService,
    private readonly videosService: VideosService,
    private readonly storageService: StorageService,
  ) {}

  /** Opens the multipart upload in the storage and registers the draft. */
  async start(
    userId: string,
    dto: CreateVideoDto,
  ): Promise<CreatedVideoResponseDto> {
    const channel = await this.channelsService.findByUserId(userId);
    if (!channel) throw new ChannelNotFoundException();

    const videoId = randomUUID();
    const storageKey = videoStorageKeys(videoId).original;
    const uploadId = await this.storageService.createMultipartUpload(
      storageKey,
      dto.content_type,
    );

    try {
      const video = await this.videosService.createDraft({
        id: videoId,
        channelId: channel.id,
        title: dto.title,
        originalFilename: dto.filename,
        contentType: dto.content_type,
        sizeBytes: dto.size_bytes,
        storageKey,
        uploadId,
      });
      return {
        public_id: video.public_id,
        title: video.title,
        status: video.status,
        upload: {
          part_size: UPLOAD_PART_SIZE_BYTES,
          part_count: countUploadParts(video.size_bytes),
        },
      };
    } catch (err) {
      await this.storageService.abortMultipartUpload(storageKey, uploadId);
      throw err;
    }
  }
}

import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { Channel } from '../channels/entities/channel.entity';
import { VideoNotFoundException } from '../common/exceptions/domain.exception';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { createUserWithChannel, createVideo } from '../test/video-fixtures';
import { User } from '../users/entities/user.entity';
import { Video } from './entities/video.entity';
import { VideosService } from './videos.service';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];

describe('VideosService (integration)', () => {
  let dataSource: DataSource;
  let service: VideosService;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    service = new VideosService(dataSource.getRepository(Video));
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  describe('createDraft', () => {
    it('persists a draft in the channel with a public id', async () => {
      const { channel } = await createUserWithChannel(dataSource);
      const id = randomUUID();

      await service.createDraft({
        id,
        channelId: channel.id,
        originalFilename: 'my trip.mov',
        contentType: 'video/quicktime',
        sizeBytes: 10 * 1024 ** 3,
        storageKey: `videos/${id}/original`,
        uploadId: 'upload-id',
      });

      const saved = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id });
      expect(saved).toMatchObject({
        channel_id: channel.id,
        title: 'my trip',
        status: 'draft',
        size_bytes: 10 * 1024 ** 3,
        upload_id: 'upload-id',
      });
      expect(saved.public_id).toMatch(/^[A-Za-z0-9_-]{11}$/);
    });
  });

  describe('findOwnedOrFail', () => {
    it('returns the video to its owner only', async () => {
      const owner = await createUserWithChannel(dataSource);
      const other = await createUserWithChannel(dataSource);
      const video = await createVideo(dataSource, owner.channel);

      await expect(
        service.findOwnedOrFail(video.public_id, owner.user.id),
      ).resolves.toMatchObject({ id: video.id });
      await expect(
        service.findOwnedOrFail(video.public_id, other.user.id),
      ).rejects.toBeInstanceOf(VideoNotFoundException);
    });
  });
});

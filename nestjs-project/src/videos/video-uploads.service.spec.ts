import { ChannelNotFoundException } from '../common/exceptions/domain.exception';
import { UPLOAD_PART_SIZE_BYTES } from './videos.constants';
import { VideoUploadsService } from './video-uploads.service';

function makeDeps() {
  const channelsService = {
    findByUserId: jest.fn().mockResolvedValue({ id: 'channel-id' }),
  };
  const videosService = {
    createDraft: jest.fn(
      (draft: {
        id: string;
        sizeBytes: number;
        storageKey: string;
        uploadId: string;
      }) =>
        Promise.resolve({
          id: draft.id,
          public_id: 'public-id',
          title: 'clip',
          status: 'draft',
          size_bytes: draft.sizeBytes,
        }),
    ),
  };
  const storageService = {
    createMultipartUpload: jest.fn().mockResolvedValue('upload-id'),
    abortMultipartUpload: jest.fn().mockResolvedValue(undefined),
  };
  const service = new VideoUploadsService(
    channelsService as any,
    videosService as any,
    storageService as any,
  );
  return { service, channelsService, videosService, storageService };
}

const DTO = {
  filename: 'clip.mp4',
  content_type: 'video/mp4',
  size_bytes: UPLOAD_PART_SIZE_BYTES * 3 + 1,
};

describe('VideoUploadsService', () => {
  describe('start', () => {
    it('returns the draft with the part plan', async () => {
      const { service, storageService, videosService } = makeDeps();

      const result = await service.start('user-id', DTO);

      expect(result).toEqual({
        public_id: 'public-id',
        title: 'clip',
        status: 'draft',
        upload: { part_size: UPLOAD_PART_SIZE_BYTES, part_count: 4 },
      });
      const [key] = storageService.createMultipartUpload.mock.calls[0] as [
        string,
      ];
      const [draft] = videosService.createDraft.mock.calls[0] as [
        { id: string; storageKey: string; uploadId: string },
      ];
      expect(key).toBe(`videos/${draft.id}/original`);
      expect(draft.storageKey).toBe(key);
      expect(draft.uploadId).toBe('upload-id');
    });

    it('fails without opening an upload when the user has no channel', async () => {
      const { service, channelsService, storageService } = makeDeps();
      channelsService.findByUserId.mockResolvedValue(null);

      await expect(service.start('user-id', DTO)).rejects.toBeInstanceOf(
        ChannelNotFoundException,
      );
      expect(storageService.createMultipartUpload).not.toHaveBeenCalled();
    });

    it('aborts the upload when the draft cannot be saved', async () => {
      const { service, videosService, storageService } = makeDeps();
      const failure = new Error('database down');
      videosService.createDraft.mockRejectedValue(failure);

      await expect(service.start('user-id', DTO)).rejects.toBe(failure);
      expect(storageService.abortMultipartUpload).toHaveBeenCalledWith(
        expect.stringMatching(/^videos\/.+\/original$/),
        'upload-id',
      );
    });
  });
});

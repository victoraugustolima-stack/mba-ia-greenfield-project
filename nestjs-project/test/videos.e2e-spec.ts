import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { MailService } from '../src/mail/mail.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { putPart } from '../src/test/upload-helpers';
import { Video } from '../src/videos/entities/video.entity';

const GiB = 1024 ** 3;

describe('Videos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let throttlerStorage: ThrottlerStorageService;
  let userCounter = 0;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    throttlerStorage =
      moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    throttlerStorage.storage.clear();
  });

  function http() {
    return request(app.getHttpServer());
  }

  async function loginNewUser(): Promise<string> {
    const email = `videos_e2e_${++userCounter}@example.com`;
    const password = 'password123';
    const mailService = app.get(MailService);
    let token = '';
    jest
      .spyOn(mailService, 'sendConfirmationEmail')
      .mockImplementationOnce(async (_e: string, _n: string, t: string) => {
        token = t;
      });
    await http().post('/auth/register').send({ email, password }).expect(201);
    await http().get('/auth/confirm-email').query({ token }).expect(204);
    const res = await http()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.access_token as string;
  }

  describe('POST /videos', () => {
    it('returns 201 and registers a draft in the channel of the user', async () => {
      const token = await loginNewUser();

      const res = await http()
        .post('/videos')
        .auth(token, { type: 'bearer' })
        .send({
          filename: 'Holiday.mp4',
          content_type: 'video/mp4',
          size_bytes: 40 * 1024 * 1024,
        })
        .expect(201);

      expect(res.body).toEqual({
        public_id: expect.stringMatching(/^[A-Za-z0-9_-]{11}$/),
        title: 'Holiday',
        status: 'draft',
        upload: { part_size: 16 * 1024 * 1024, part_count: 3 },
      });
      const video = await dataSource.getRepository(Video).findOneOrFail({
        where: { public_id: res.body.public_id },
        relations: { channel: { user: true } },
      });
      expect(video.status).toBe('draft');
      expect(video.upload_id).toEqual(expect.any(String));
      expect(video.channel.user.email).toContain('videos_e2e_');
    });

    it('accepts exactly 10 GiB and refuses one byte more', async () => {
      const token = await loginNewUser();
      const body = { filename: 'big.mkv', content_type: 'video/x-matroska' };

      const accepted = await http()
        .post('/videos')
        .auth(token, { type: 'bearer' })
        .send({ ...body, size_bytes: 10 * GiB })
        .expect(201);
      const refused = await http()
        .post('/videos')
        .auth(token, { type: 'bearer' })
        .send({ ...body, size_bytes: 10 * GiB + 1 })
        .expect(400);

      expect(accepted.body.upload.part_count).toBe(640);
      expect(refused.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for an unsupported content type and unknown fields', async () => {
      const token = await loginNewUser();

      const res = await http()
        .post('/videos')
        .auth(token, { type: 'bearer' })
        .send({
          filename: 'notes.txt',
          content_type: 'text/plain',
          size_bytes: 10,
          status: 'ready',
        })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.message).toEqual(
        expect.arrayContaining([
          expect.stringContaining('content_type'),
          expect.stringContaining('status'),
        ]),
      );
    });

    it('returns 401 without an access token', async () => {
      await http()
        .post('/videos')
        .send({ filename: 'a.mp4', content_type: 'video/mp4', size_bytes: 1 })
        .expect(401);
    });
  });

  async function startUpload(
    token: string,
    file: Buffer,
  ): Promise<{ public_id: string }> {
    const res = await http()
      .post('/videos')
      .auth(token, { type: 'bearer' })
      .send({
        filename: 'clip.mp4',
        content_type: 'video/mp4',
        size_bytes: file.length,
      })
      .expect(201);
    return res.body as { public_id: string };
  }

  describe('upload flow', () => {
    const file = Buffer.from('not a real video, enough for the upload');

    it('lists stored parts, signs part URLs and completes with 202', async () => {
      const token = await loginNewUser();
      const { public_id } = await startUpload(token, file);

      const empty = await http()
        .get(`/videos/${public_id}/upload`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(empty.body).toEqual({
        part_size: 16 * 1024 * 1024,
        part_count: 1,
        uploaded_parts: [],
      });

      const urls = await http()
        .post(`/videos/${public_id}/upload/part-urls`)
        .auth(token, { type: 'bearer' })
        .send({ part_numbers: [1] })
        .expect(200);
      expect(urls.body.expires_in).toBe(3600);
      expect(urls.body.parts).toEqual([
        { part_number: 1, size_bytes: file.length, url: expect.any(String) },
      ]);
      await expect(putPart(urls.body.parts[0].url, file)).resolves.toBe(200);

      const stored = await http()
        .get(`/videos/${public_id}/upload`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(stored.body.uploaded_parts).toEqual([
        { part_number: 1, size_bytes: file.length },
      ]);

      const completed = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .auth(token, { type: 'bearer' })
        .expect(202);
      expect(completed.body).toEqual({ public_id, status: 'processing' });

      const repeated = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .auth(token, { type: 'bearer' })
        .expect(202);
      expect(repeated.body.status).toBe('processing');

      const closed = await http()
        .get(`/videos/${public_id}/upload`)
        .auth(token, { type: 'bearer' })
        .expect(409);
      expect(closed.body.error).toBe('VIDEO_UPLOAD_CLOSED');
    });

    it('returns 409 VIDEO_UPLOAD_INCOMPLETE when parts are missing', async () => {
      const token = await loginNewUser();
      const { public_id } = await startUpload(token, file);

      const res = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .auth(token, { type: 'bearer' })
        .expect(409);

      expect(res.body.error).toBe('VIDEO_UPLOAD_INCOMPLETE');
      const video = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ public_id });
      expect(video.status).toBe('draft');
    });

    it('validates part numbers', async () => {
      const token = await loginNewUser();
      const { public_id } = await startUpload(token, file);
      const partUrls = (body: object) =>
        http()
          .post(`/videos/${public_id}/upload/part-urls`)
          .auth(token, { type: 'bearer' })
          .send(body);

      const outside = await partUrls({ part_numbers: [2] }).expect(400);
      expect(outside.body.error).toBe('INVALID_PART_NUMBER');

      for (const part_numbers of [[], [0], [1, 1], [1.5]]) {
        const invalid = await partUrls({ part_numbers }).expect(400);
        expect(invalid.body.error).toBe('VALIDATION_ERROR');
      }
    });

    it('answers 404 to anyone who is not the owner', async () => {
      const owner = await loginNewUser();
      const other = await loginNewUser();
      const { public_id } = await startUpload(owner, file);

      const calls = [
        () => http().get(`/videos/${public_id}/upload`),
        () =>
          http()
            .post(`/videos/${public_id}/upload/part-urls`)
            .send({ part_numbers: [1] }),
        () => http().post(`/videos/${public_id}/upload/complete`),
      ];
      for (const call of calls) {
        const res = await call().auth(other, { type: 'bearer' }).expect(404);
        expect(res.body.error).toBe('VIDEO_NOT_FOUND');
      }
    });

    it('returns 401 without an access token', async () => {
      await http().get('/videos/abcdefghijk/upload').expect(401);
      await http()
        .post('/videos/abcdefghijk/upload/part-urls')
        .send({ part_numbers: [1] })
        .expect(401);
      await http().post('/videos/abcdefghijk/upload/complete').expect(401);
    });
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DRAMA_MAX_FALLBACK_ATTEMPTS,
  dramaAttemptedQualitiesForVideo,
  dramaFallbackAttemptKey,
  dramaMetadataSignature,
  dramaNeedsH264ForCodec,
  dramaPlaybackFormatLabel,
  dramaStreamUrl,
  dramaStreamVideoId,
  isDirectPlayableDramaCodec,
  isDramaHEVCCodec,
  isDramaVVCCodec,
  latchDramaStreamQuality,
  pickDramaFallbackQuality,
  pickDramaPlaybackQuality,
  pickDramaQuality,
  resolutionHeight,
  resolveDramaDownloadQuality,
  retryDramaFallbackAfterMetadata,
  withDramaAuthToken,
} from '../src/services/dramaQuality.ts';
import {
  dramaCacheUploadUrl,
  dramaPlaybackUrl,
  dramaSourceUrl,
} from '../src/services/dramaTranscode.ts';

const list = [
  { label: '360p', width: 642, height: 360, bitrate: 222785, codec: 'bytevc1', default: false, url: '' },
  { label: '480p', width: 854, height: 480, bitrate: 311762, codec: 'bytevc1', default: false, url: '' },
  { label: '540p', width: 962, height: 540, bitrate: 322781, codec: 'bytevc1', default: false, url: '' },
  { label: '720p', width: 1282, height: 720, bitrate: 359691, codec: 'bytevc1', default: true, url: '' },
  { label: '1080p', width: 1924, height: 1080, bitrate: 619401, codec: 'bytevc1', default: false, url: '' },
];

test('没有设置过清晰度时自动选最高档', () => {
  assert.equal(pickDramaQuality(list, ''), '1080p');
});

test('设置过且存在同档时用同档', () => {
  assert.equal(pickDramaQuality(list, '720p'), '720p');
  assert.equal(pickDramaQuality(list, '1080P'), '1080p');
});

test('设置过但这一集缺该档时选高度最接近的', () => {
  const partial = list.filter((item) => item.label !== '1080p');
  assert.equal(pickDramaQuality(partial, '1080p'), '720p');
  assert.equal(pickDramaQuality(partial, '540p'), '540p');
  assert.equal(pickDramaQuality(partial, '480p'), '480p');
  // 900p 到 720p / 1080p 距离相同，按「同距离优先更高」给 1080p
  assert.equal(pickDramaQuality(list, '900p'), '1080p');
});

test('标签高度解析兼容 4K / 大写 P', () => {
  assert.equal(resolutionHeight('720P'), 720);
  assert.equal(resolutionHeight('4K'), 2160);
  assert.equal(resolutionHeight('原始'), 0);
});

test('分辨率格式标注区分 VVC 固定转 MP4 与 HEVC 原生支持', () => {
  assert.equal(dramaPlaybackFormatLabel('bytevc2', false), 'VVC→MP4');
  assert.equal(dramaPlaybackFormatLabel('vvc1', true), 'VVC→MP4');
  assert.equal(dramaPlaybackFormatLabel('bytevc1', false), 'HEVC→MP4');
  assert.equal(dramaPlaybackFormatLabel('hvc1', true), 'HEVC');
  assert.equal(dramaPlaybackFormatLabel('h264', false), 'H.264');
  assert.equal(dramaPlaybackFormatLabel('', false), '');
  assert.equal(isDramaVVCCodec('BYTEVC2'), true);
  assert.equal(isDramaVVCCodec('bytevc1'), false);
  assert.equal(isDramaHEVCCodec('bytevc1'), true);
});

test('VVC 档不再被前端偷换成别的档位', () => {
  const mixed = [
    { label: '360p', width: 642, height: 360, bitrate: 190000, codec: 'bytevc2', default: false, url: '' },
    { label: '480p', width: 854, height: 480, bitrate: 280000, codec: 'bytevc2', default: false, url: '' },
    { label: '720p', width: 1282, height: 720, bitrate: 400000, codec: 'bytevc2', default: true, url: '' },
    { label: '1080p', width: 1922, height: 1080, bitrate: 1000000, codec: 'bytevc1', default: false, url: '' },
  ];
  assert.equal(pickDramaQuality(mixed, '720p'), '720p');
  assert.equal(pickDramaPlaybackQuality(mixed, '720p'), '720p');
  assert.equal(pickDramaPlaybackQuality(mixed, '360p'), '360p');
  assert.equal(pickDramaPlaybackQuality(mixed, ''), '1080p');
  assert.equal(pickDramaPlaybackQuality(list, '720p'), '720p');
  const allVvc = mixed.map((item) => ({ ...item, codec: 'bytevc2' }));
  assert.equal(pickDramaPlaybackQuality(allVvc, '720p'), '720p');
  assert.equal(isDirectPlayableDramaCodec('bytevc1'), true);
  assert.equal(isDirectPlayableDramaCodec('bytevc2'), false);
});

test('下载清晰度保留手动选择，自动档才选最高可播放档', () => {
  const mixed = [
    { label: '360p', width: 642, height: 360, bitrate: 190000, codec: 'bytevc2', default: false, url: '' },
    { label: '720p', width: 1282, height: 720, bitrate: 400000, codec: 'bytevc2', default: true, url: '' },
    { label: '1080p', width: 1922, height: 1080, bitrate: 1000000, codec: 'bytevc1', default: false, url: '' },
  ];
  assert.equal(resolveDramaDownloadQuality(mixed, '720p'), '720p');
  assert.equal(resolveDramaDownloadQuality(mixed, '360P'), '360P');
  assert.equal(resolveDramaDownloadQuality(mixed, ''), '1080p');
});

test('补齐清晰度元数据不会改写已经起播的流档位', () => {
  const mixed = [
    { label: '360p', width: 642, height: 360, bitrate: 190000, codec: 'bytevc2', default: false, url: '' },
    { label: '720p', width: 1282, height: 720, bitrate: 400000, codec: 'bytevc2', default: true, url: '' },
    { label: '1080p', width: 1922, height: 1080, bitrate: 1000000, codec: 'bytevc1', default: false, url: '' },
  ];
  const initial = latchDramaStreamQuality({ videoId: '', quality: '' }, 'vid-1', [], '360p');
  assert.deepEqual(initial, { videoId: 'vid-1', quality: '360p' });
  const withMeta = latchDramaStreamQuality(initial, 'vid-1', mixed, '360p');
  assert.deepEqual(withMeta, initial);
  const nextEpisode = latchDramaStreamQuality(initial, 'vid-2', mixed, '360p');
  assert.deepEqual(nextEpisode, { videoId: 'vid-2', quality: '360p' });
  const autoNext = latchDramaStreamQuality({ videoId: 'vid-1', quality: '' }, 'vid-2', mixed, '');
  assert.deepEqual(autoNext, { videoId: 'vid-2', quality: '1080p' });
});

test('分辨率元数据补齐前后同一集的流地址保持不变', () => {
  const locked = latchDramaStreamQuality({ videoId: '', quality: '' }, 'vid-1', [], '720p');
  const before = dramaStreamUrl('vid-1', locked.quality, true, true);
  assert.equal(before, '/drama-stream/vid-1?q=720p&hevc=1');
  const after = dramaStreamUrl(
    'vid-1',
    latchDramaStreamQuality(locked, 'vid-1', list, '720p').quality,
    true,
    true,
  );
  assert.equal(after, before);
  assert.equal(dramaStreamUrl('vid-1', '720p', true, false), '/drama-stream/vid-1?q=720p&hevc=0');
  assert.equal(dramaStreamUrl('vid-1', '720p', true), '/drama-stream/vid-1?q=720p&hevc=0');
  assert.equal(dramaStreamUrl('vid-1', '', true, true), '/drama-stream/vid-1?hevc=1');
  assert.equal(dramaStreamUrl('vid-1', '', true, false), '/drama-stream/vid-1?hevc=0');
  assert.equal(dramaStreamUrl('vid-1', '720p', false, true), '/drama-stream/vid-1');
  assert.equal(dramaStreamUrl('', '720p', true, true), '');
});

test('流地址 hevc 契约与 HEAD 探测一致，source/cache 保持原规则', () => {
  assert.equal(dramaPlaybackUrl('vid-1', '720p', true), '/drama-stream/vid-1?q=720p&hevc=1');
  assert.equal(dramaPlaybackUrl('vid-1', '', false), '/drama-stream/vid-1?hevc=0');
  assert.equal(dramaSourceUrl('vid-1', '720p'), '/drama-source/vid-1?q=720p');
  assert.equal(dramaCacheUploadUrl('vid-1', '720p'), '/drama-cache/vid-1?q=720p');
});

test('从流地址取 videoId，避免相似 id 误判为同集', () => {
  assert.equal(dramaStreamVideoId('/drama-stream/vid-1?q=720p&hevc=1'), 'vid-1');
  assert.equal(dramaStreamVideoId('http://localhost/drama-stream/vid-10?hevc=0'), 'vid-10');
  assert.equal(dramaStreamVideoId('/drama-stream/a%20b?q=480p&hevc=1'), 'a b');
  assert.equal(dramaStreamVideoId('/drama-source/vid-1?q=720p'), '');
  assert.equal(dramaStreamVideoId(''), '');
});

test('withDramaAuthToken 统一给媒体请求拼 token 且不破坏既有 query', () => {
  // 无 token：原样返回（Node 单测/未登录时不影响既有 URL 断言）
  assert.equal(withDramaAuthToken('/drama-source/vid-1?q=720p', ''), '/drama-source/vid-1?q=720p');
  assert.equal(withDramaAuthToken('/drama-source/vid-1?q=720p', '   '), '/drama-source/vid-1?q=720p');
  assert.equal(withDramaAuthToken('', 'tok'), '');
  // 已有 query 用 & 追加并编码
  assert.equal(
    withDramaAuthToken('/drama-stream/vid-1?q=720p&hevc=1', 'a b+c'),
    '/drama-stream/vid-1?q=720p&hevc=1&token=a%20b%2Bc',
  );
  // 无 query 用 ? 追加
  assert.equal(withDramaAuthToken('/drama-progress', 'tok'), '/drama-progress?token=tok');
  assert.equal(withDramaAuthToken('/drama-progress?videoId=v1', ' tok '), '/drama-progress?videoId=v1&token=tok');
  // 已带 token 不重复拼接；hash 保留在 token 之后
  assert.equal(
    withDramaAuthToken('/drama-source/vid-1?q=720p&token=old', 'new'),
    '/drama-source/vid-1?q=720p&token=old',
  );
  assert.equal(
    withDramaAuthToken('/drama-source/vid-1?q=720p#frag', 'tok'),
    '/drama-source/vid-1?q=720p&token=tok#frag',
  );
  assert.equal(
    withDramaAuthToken('/drama-stream/vid-1?token=old', 'new'),
    '/drama-stream/vid-1?token=old',
  );
  // 绝对地址同样适用
  assert.equal(
    withDramaAuthToken('http://127.0.0.1:8787/drama-cache/vid-1?q=720p', 'tok'),
    'http://127.0.0.1:8787/drama-cache/vid-1?q=720p&token=tok',
  );
});

test('离线下载按片源编码决定是否立即转 H.264', () => {
  assert.equal(dramaNeedsH264ForCodec('bytevc2', true), true);
  assert.equal(dramaNeedsH264ForCodec('vvc1', false), true);
  assert.equal(dramaNeedsH264ForCodec('bytevc1', false), true);
  assert.equal(dramaNeedsH264ForCodec('hevc', true), false);
  assert.equal(dramaNeedsH264ForCodec('h264', false), false);
  assert.equal(dramaNeedsH264ForCodec('', false), false);
});

test('分集失败自动回退：优先真实 default 档，不被冲突的 defaultResolution 带偏', () => {
  assert.equal(DRAMA_MAX_FALLBACK_ATTEMPTS, 2);
  // 后端把 1280x720 标成 1080p 时 defaultResolution 可能还是 1080p，但真实 default 在 720p。
  const conflict = list.map((item) => ({ ...item, height: item.label === '1080p' ? 720 : item.height }));
  assert.equal(
    pickDramaFallbackQuality(conflict, '1080p', { defaultResolution: '1080p' }),
    '720p',
  );
  // 当前档本身带 default 也不能选回自己，应继续选真实较低档。
  const defaultActive = list.map((item) => ({ ...item, default: item.label === '1080p' }));
  assert.equal(pickDramaFallbackQuality(defaultActive, '1080p'), '720p');
  // 不是默认档的中间档优先选「下一次档」；没有 default 标记时按 height 降一档。
  const plain = list.map((item) => ({ ...item, default: false }));
  assert.equal(pickDramaFallbackQuality(plain, '1080p'), '720p');
  assert.equal(pickDramaFallbackQuality(plain, '720p'), '540p');
  // 默认档在较低档位时优先默认档（跳过 720 选 480）。
  const lowDefault = list.map((item) => ({ ...item, default: item.label === '480p' }));
  assert.equal(pickDramaFallbackQuality(lowDefault, '1080p'), '480p');
  // 标签大小写不敏感且不会返回与当前档同名的档。
  assert.equal(pickDramaFallbackQuality(list, '1080P'), '720p');
  assert.equal(pickDramaFallbackQuality(plain, '360p'), '');
  assert.equal(pickDramaFallbackQuality([], '1080p'), '');
  // 无法解析当前档高度时只信任 default 档。
  assert.equal(pickDramaFallbackQuality(list, '原始'), '720p');
  assert.equal(pickDramaFallbackQuality(plain, '原始'), '');
});

test('分集失败自动回退：attempted 集合防循环，同高度可按更低码率回退', () => {
  const plain = list.map((item) => ({ ...item, default: false }));
  assert.equal(pickDramaFallbackQuality(plain, '1080p', { attempted: ['1080p'] }), '720p');
  assert.equal(
    pickDramaFallbackQuality(plain, '1080p', { attempted: ['1080p', '720p'] }),
    '540p',
  );
  assert.equal(
    pickDramaFallbackQuality(plain, '1080p', {
      attempted: ['1080p', '720p', '540p', '480p', '360p'],
    }),
    '',
  );
  const sameHeight = [
    { label: '720p-high', width: 1280, height: 720, bitrate: 900000, codec: 'h264', default: false, url: '' },
    { label: '720p-low', width: 1280, height: 720, bitrate: 400000, codec: 'h264', default: false, url: '' },
    { label: '1080p', width: 1920, height: 1080, bitrate: 1200000, codec: 'h264', default: false, url: '' },
  ];
  assert.equal(pickDramaFallbackQuality(sameHeight, '720p-high'), '720p-low');
  assert.equal(pickDramaFallbackQuality(sameHeight, '720p-high', { attempted: ['720p-low'] }), '');
});

test('分集回退尝试键与已尝试档位按集隔离', () => {
  assert.equal(dramaFallbackAttemptKey('vid-1', '720P'), 'vid-1\u0000720p');
  assert.equal(dramaFallbackAttemptKey('', '720p'), '');
  assert.equal(dramaFallbackAttemptKey('vid-1', '   '), '');
  const keys = new Set([
    dramaFallbackAttemptKey('vid-1', '1080p'),
    dramaFallbackAttemptKey('vid-1', '720p'),
    dramaFallbackAttemptKey('vid-10', '1080p'),
    dramaFallbackAttemptKey('vid-1', '720P'),
  ]);
  assert.deepEqual(dramaAttemptedQualitiesForVideo(keys, 'vid-1'), ['1080p', '720p']);
  assert.deepEqual(dramaAttemptedQualitiesForVideo(keys, 'vid-10'), ['1080p']);
  assert.deepEqual(dramaAttemptedQualitiesForVideo(keys, 'vid-2'), []);
  assert.deepEqual(dramaAttemptedQualitiesForVideo(keys, ''), []);
});

test('分集失败后元数据合并到新 default/档位列表时只自动重试一次可用回退档', () => {
  const stale = [
    { label: '1080p', width: 1920, height: 1080, bitrate: 1200000, codec: 'bytevc1', default: false, url: '' },
  ];
  const fresh = [
    { label: '1080p', width: 1920, height: 1080, bitrate: 1200000, codec: 'bytevc1', default: false, url: '' },
    { label: '720p', width: 1280, height: 720, bitrate: 400000, codec: 'bytevc1', default: true, url: '' },
    { label: '540p', width: 962, height: 540, bitrate: 300000, codec: 'bytevc1', default: false, url: '' },
  ];
  const staleSig = dramaMetadataSignature(stale, '1080p');
  const freshSig = dramaMetadataSignature(fresh, '1080p');
  assert.notEqual(staleSig, freshSig);
  assert.equal(
    dramaMetadataSignature(fresh, '720p') !== freshSig,
    true,
    'defaultResolution 变化也必须改变签名',
  );
  const attempts = new Set([dramaFallbackAttemptKey('ep-139', '1080p')]);
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-139',
      activeQuality: '1080p',
      attempted: attempts,
      failedSignature: staleSig,
      resolutions: fresh,
      defaultResolution: '1080p',
    }),
    '720p',
  );
  // 元数据没变 / 已重试过 / 换了集，都不能再触发。
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-139',
      activeQuality: '1080p',
      attempted: attempts,
      failedSignature: staleSig,
      resolutions: stale,
      defaultResolution: '1080p',
    }),
    '',
  );
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-139',
      activeQuality: '1080p',
      attempted: attempts,
      failedSignature: staleSig,
      resolutions: fresh,
      defaultResolution: '1080p',
      metadataRetried: true,
    }),
    '',
  );
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-140',
      activeQuality: '1080p',
      attempted: attempts,
      failedSignature: staleSig,
      resolutions: fresh,
      defaultResolution: '1080p',
    }),
    '',
  );
  // 已用完回退预算（超过 2 个已尝试档）后即使元数据更新也不再重试。
  attempts.add(dramaFallbackAttemptKey('ep-139', '720p'));
  attempts.add(dramaFallbackAttemptKey('ep-139', '540p'));
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-139',
      activeQuality: '540p',
      attempted: attempts,
      failedSignature: staleSig,
      resolutions: fresh,
      defaultResolution: '1080p',
    }),
    '',
  );
  // 失败发生在 720p（第二次失败）时，合并到带 540p 的新元数据仍可重试一次。
  const afterFirstFallback = new Set([
    dramaFallbackAttemptKey('ep-139', '1080p'),
    dramaFallbackAttemptKey('ep-139', '720p'),
  ]);
  assert.equal(
    retryDramaFallbackAfterMetadata({
      failedVideoId: 'ep-139',
      currentVideoId: 'ep-139',
      activeQuality: '720p',
      attempted: afterFirstFallback,
      failedSignature: staleSig,
      resolutions: fresh,
      defaultResolution: '1080p',
    }),
    '540p',
  );
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildPipQualityOptions } from '../src/services/dramaPipStyles.ts';

test('分辨率菜单：自动 + 各档位，当前档标 active', () => {
  const options = buildPipQualityOptions([{ label: '1080p' }, { label: '720p' }], '1080p', '1080p');
  assert.deepEqual(options.map((o) => o.value), ['', '1080p', '720p']);
  assert.equal(options[0].active, false);
  assert.equal(options[1].active, true);
  assert.equal(options[2].active, false);
  assert.equal(options[0].label, '自动（1080p）');
});

test('分辨率菜单：重复档位去重，用户档位不在列表时仍出现', () => {
  const dedup = buildPipQualityOptions([{ label: '1080p' }, { label: '1080P' }], '', '');
  assert.deepEqual(dedup.map((o) => o.value), ['', '1080p']);
  assert.equal(dedup[0].label, '自动');
  assert.equal(dedup[0].active, true);

  const stale = buildPipQualityOptions([{ label: '720p' }], '1080p', '720p');
  assert.deepEqual(stale.map((o) => o.value), ['', '720p', '1080p']);
  assert.equal(stale.at(-1).active, true, '用户选的档位要能看到自己在哪一档');
});

test('主流程已移除 document PiP 请求、样式镜像与标题栏提示死代码', () => {
  const styles = readFileSync(new URL('../src/services/dramaPipStyles.ts', import.meta.url), 'utf8');
  assert.equal(styles.includes('mirrorStyles'), false, 'document PiP 样式镜像应已清理');
  assert.equal(styles.includes('watchStyleMutations'), false);
  assert.equal(styles.includes('data-pip-mirrored'), false);
  assert.equal(styles.includes('hasDocumentPip'), false);
  assert.equal(styles.includes('documentPictureInPicture'), false);

  const controls = readFileSync(new URL('../src/components/DramaControls/index.tsx', import.meta.url), 'utf8');
  assert.equal(controls.includes('documentPictureInPicture'), false, 'DramaControls 不再走 document PiP');
  assert.equal(controls.includes('requestWindow'), false);
  assert.equal(controls.includes('createPortal'), false);
  assert.equal(controls.includes('drama-pip-titlebar-hint'), false, '标题栏提示条 DOM 与样式应已清理');
  assert.equal(controls.includes('pipShellHintText'), false, 'DramaControls 不应再引用提示文案');
  assert.equal(controls.includes('pip-react-host'), false, 'document PiP 专用宿主样式应已清理');
  assert.equal(controls.includes('PIP_CSS'), false, 'document PiP 专用样式表应已清理');

  const page = readFileSync(new URL('../src/pages/Drama/index.tsx', import.meta.url), 'utf8');
  assert.equal(page.includes('documentPictureInPicture'), false, '播放页不再请求 document PiP');
  assert.equal(page.includes('requestWindow'), false);
  assert.match(page, /requestPictureInPicture/, '浏览器模式应走原生视频 PiP');
  assert.match(page, /enterpictureinpicture/);
  assert.match(page, /leavepictureinpicture/);
  assert.match(page, /exitPictureInPicture/);

  const media = readFileSync(new URL('../src/services/dramaMedia.ts', import.meta.url), 'utf8');
  assert.equal(media.includes('disablePictureInPicture = true'), false, '不能再禁用原生视频 PiP');
  assert.equal(media.includes('documentPictureInPicture'), false, '不再保留 document PiP 分支');
  assert.match(media, /disablePictureInPicture = false/);
  assert.match(media, /pictureInPictureElement/, '换集/换源时原 video 仍在 PiP 中要原地复用');
});

test('缩放热区层级低于工具栏/进度条，旧壳按能力降级且不占 Tab 焦点', () => {
  const css = readFileSync(new URL('../src/styles/drama-theater.css', import.meta.url), 'utf8');
  const zIndexFor = (selector) => {
    let from = 0;
    for (;;) {
      const at = css.indexOf(selector, from);
      assert.ok(at >= 0, `缺少带 z-index 的样式块 ${selector}`);
      const open = css.indexOf('{', at);
      const close = css.indexOf('}', open);
      const match = css.slice(open, close).match(/z-index:\s*(\d+)/);
      if (match) return Number(match[1]);
      from = at + selector.length;
    }
  };
  const handleZ = zIndexFor('.drama-pip-resize-handle {');
  const edgeZ = zIndexFor('.drama-pip-resize-edge {');
  const toolsZ = zIndexFor('.drama-pip-tools {');
  const seekZ = zIndexFor('.drama-pip-series-seek {');
  assert.ok(toolsZ > handleZ, `工具栏 z=${toolsZ} 应高于角热区 z=${handleZ}，关闭按钮不被抢点击`);
  assert.ok(seekZ > handleZ, `进度条 z=${seekZ} 应高于角热区 z=${handleZ}，进度条两端可点`);
  assert.ok(handleZ > zIndexFor('.drama-pip-drag {'), '角热区应高于拖动条，拉左上角不是拖窗');
  assert.ok(handleZ > edgeZ, '角热区应高于边热区');

  const controls = readFileSync(new URL('../src/components/DramaControls/index.tsx', import.meta.url), 'utf8');
  assert.match(controls, /tabIndex=\{-1\}/, '缩放热区 button 不进入 Tab 焦点序列');
  assert.match(controls, /pipResizeCapabilities\(goPipBridge\(\)\)/, '按壳能力决定热区');
  assert.match(controls, /if \(!caps\.legacyResize\) return null;/, '旧壳无 SE 桥时不渲染热区');
  assert.equal(
    controls.includes("edge === 'nw' || edge === 'ne' || edge === 'sw' || edge === 'se'"),
    false,
    '旧壳不再把 NW/NE/SW 回退到固定右下角缩放入口',
  );
  assert.match(controls, /if \(edge === 'se'\) \{\s*bridge\.goPipResize\?\.\(\);/, '旧壳回退仅保留 SE');
});

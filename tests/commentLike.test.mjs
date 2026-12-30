import assert from 'node:assert/strict';
import test from 'node:test';

import { createCommentLike, optimisticLike } from '../src/components/CommentDrawer/commentLike.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('optimisticLike 点赞 +1、取消 -1 且计数不为负', () => {
  assert.deepEqual(optimisticLike({ liked: false, count: 3 }, true), { liked: true, count: 4 });
  assert.deepEqual(optimisticLike({ liked: true, count: 3 }, false), { liked: false, count: 2 });
  assert.deepEqual(optimisticLike({ liked: true, count: 0 }, false), { liked: false, count: 0 });
});

test('点赞先乐观更新界面，请求成功后保持新状态', async () => {
  const seen = [];
  const ctrl = createCommentLike({ liked: false, count: 5 }, (s) => seen.push(s));
  let calledWith;
  const result = await ctrl.toggle(async (like) => {
    calledWith = like;
    assert.deepEqual(ctrl.state, { liked: true, count: 6 });
    assert.equal(ctrl.pending, true);
  });
  assert.equal(calledWith, true);
  assert.equal(result.ok, true);
  assert.deepEqual(result.state, { liked: true, count: 6 });
  assert.deepEqual(seen, [{ liked: true, count: 6 }]);
  assert.equal(ctrl.pending, false);
});

test('取消点赞失败时回滚状态与计数，并提示失败动作', async () => {
  const seen = [];
  const errors = [];
  const ctrl = createCommentLike({ liked: true, count: 9 }, (s) => seen.push(s));
  const boom = new Error('网络错误');
  const result = await ctrl.toggle(
    async () => {
      throw boom;
    },
    (err, next) => errors.push({ err, next }),
  );
  assert.equal(result.ok, false);
  assert.deepEqual(result.state, { liked: true, count: 9 });
  assert.deepEqual(ctrl.state, { liked: true, count: 9 });
  assert.deepEqual(seen, [
    { liked: false, count: 8 },
    { liked: true, count: 9 },
  ]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].err, boom);
  assert.equal(errors[0].next, false);
});

test('请求在途时连续点击被并发保护忽略，不会发出第二个请求', async () => {
  const pending = deferred();
  let calls = 0;
  const ctrl = createCommentLike({ liked: false, count: 2 }, () => {});
  const first = ctrl.toggle(async () => {
    calls += 1;
    await pending.promise;
  });
  assert.equal(ctrl.pending, true);
  const second = await ctrl.toggle(async () => {
    calls += 1;
  });
  assert.equal(second.skipped, true);
  assert.equal(second.ok, false);
  assert.equal(calls, 1);
  assert.deepEqual(ctrl.state, { liked: true, count: 3 });

  pending.resolve();
  const firstResult = await first;
  assert.equal(firstResult.ok, true);
  assert.equal(calls, 1);
  assert.equal(ctrl.pending, false);

  // 上一个请求结束后才允许下一次点击，且此时状态已是点赞 → 取消点赞
  const third = await ctrl.toggle(async (like) => {
    calls += 1;
    assert.equal(like, false);
  });
  assert.equal(third.ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(ctrl.state, { liked: false, count: 2 });
});

test('请求在途时 reset 被忽略，避免覆盖乐观态', async () => {
  const pending = deferred();
  const ctrl = createCommentLike({ liked: false, count: 1 }, () => {});
  const attempt = ctrl.toggle(async () => {
    await pending.promise;
  });
  ctrl.reset({ liked: false, count: 1 });
  assert.deepEqual(ctrl.state, { liked: true, count: 2 });
  pending.resolve();
  await attempt;
  ctrl.reset({ liked: true, count: 7 });
  assert.deepEqual(ctrl.state, { liked: true, count: 7 });
});

// 改善要望の確かめと Issue の文面（src/request.ts）のテスト

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedbackIssueBody, feedbackIssueTitle, formatJst, parseFeedback } from '../src/request.ts';

test('parseFeedback: 種類と本文を受け取り、前後の空白を除く', () => {
  assert.deepEqual(parseFeedback({ category: 'bug', message: '  保存できない ', screen: ' 請求 ', appVersion: '1.2.3' }), {
    category: 'bug',
    message: '保存できない',
    screen: '請求',
    appVersion: '1.2.3',
  });
  assert.deepEqual(parseFeedback({ category: 'other', message: 'x' }), {
    category: 'other',
    message: 'x',
    screen: null,
    appVersion: null,
  });
});

test('parseFeedback: 形が違うものは受け取らない', () => {
  assert.equal(parseFeedback(null), null);
  assert.equal(parseFeedback('text'), null);
  assert.equal(parseFeedback({ message: 'x' }), null);
  assert.equal(parseFeedback({ category: 'idea', message: 'x' }), null);
  assert.equal(parseFeedback({ category: 'bug' }), null);
  assert.equal(parseFeedback({ category: 'bug', message: 1 }), null);
  assert.equal(parseFeedback({ category: 'bug', message: '   ' }), null);
  assert.equal(parseFeedback({ category: 'bug', message: 'x', screen: 1 }), null);
});

test('parseFeedback: 長さの上限（本文2000・画面100・バージョン40）', () => {
  assert.notEqual(parseFeedback({ category: 'bug', message: 'あ'.repeat(2000) }), null);
  assert.equal(parseFeedback({ category: 'bug', message: 'あ'.repeat(2001) }), null);
  assert.notEqual(parseFeedback({ category: 'bug', message: 'x', screen: 'あ'.repeat(100) }), null);
  assert.equal(parseFeedback({ category: 'bug', message: 'x', screen: 'あ'.repeat(101) }), null);
  assert.notEqual(parseFeedback({ category: 'bug', message: 'x', appVersion: 'v'.repeat(40) }), null);
  assert.equal(parseFeedback({ category: 'bug', message: 'x', appVersion: 'v'.repeat(41) }), null);
});

test('feedbackIssueTitle: [要望] + 本文の先頭30文字', () => {
  assert.equal(feedbackIssueTitle('短い要望'), '[要望] 短い要望');
  assert.equal(feedbackIssueTitle('一行目\n二行目'), '[要望] 一行目 二行目');
  assert.equal(feedbackIssueTitle('あ'.repeat(31)), '[要望] ' + 'あ'.repeat(30) + '…');
});

test('feedbackIssueBody: 種類・画面・ID先頭8文字・日時と、引用ブロックの本文', () => {
  const body = feedbackIssueBody({
    id: 1,
    client_id: '3f2b8c1e-9a4d-4e7b-8c2f-1a2b3c4d5e6f',
    category: 'improvement',
    message: '一行目\n# 見出し @someone',
    screen: null,
    app_version: '1.0.0',
    created_at: Date.UTC(2026, 10, 14, 15, 30),
  });
  assert.match(body, /種類: 改善の提案/);
  assert.match(body, /画面: （なし）/);
  assert.match(body, /クライアントID: 3f2b8c1e\n/);
  assert.match(body, /受付日時: 2026-11-15 00:30/);
  assert.match(body, /> 一行目\n> # 見出し @​someone/);
  assert.equal(formatJst(Date.UTC(2026, 10, 14, 15, 30)), '2026-11-15 00:30');
});

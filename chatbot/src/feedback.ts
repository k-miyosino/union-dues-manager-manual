/**
 * 改善要望の保存と、GitHub Issue の作成
 * ログには要望の本文を出さない（名前などが書かれていることがある）。件数・状態コード・id だけ出す
 */

import { Feedback, FEEDBACK_LIMIT_PER_DAY, FeedbackRecord, feedbackIssueBody, feedbackIssueTitle } from './request';

export interface FeedbackEnv {
  DB: D1Database;
  GITHUB_REPO?: string;
  GITHUB_TOKEN?: string;
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Issue 作成を試す回数の上限（cron の再送を含む）
export const MAX_ISSUE_ATTEMPTS = 5;
// cron 1回で再送する件数の上限
const RETRY_BATCH = 20;

/**
 * 保存する。同じ PC の当日（日本時間）の件数が上限なら保存せず null。
 * 件数の確認と保存を1つのSQLで行うので、同時に送られても上限を超えない。
 */
export async function saveFeedback(
  db: D1Database,
  clientId: string,
  feedback: Feedback,
  now: number = Date.now()
): Promise<number | null> {
  const dayStart = Math.floor((now + JST_OFFSET_MS) / DAY_MS) * DAY_MS - JST_OFFSET_MS;
  const row = await db
    .prepare(
      `INSERT INTO feedback (client_id, category, message, screen, app_version, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (SELECT COUNT(*) FROM feedback WHERE client_id = ?1 AND created_at >= ?7 AND created_at < ?8) < ?9
       RETURNING id`
    )
    .bind(
      clientId,
      feedback.category,
      feedback.message,
      feedback.screen,
      feedback.appVersion,
      now,
      dayStart,
      dayStart + DAY_MS,
      FEEDBACK_LIMIT_PER_DAY
    )
    .first<{ id: number }>();
  return row?.id ?? null;
}

/** Issue を作って、番号を D1 に記録する。作れなければ試行回数だけ増やす。成功したら true */
export async function createIssue(env: FeedbackEnv, record: FeedbackRecord): Promise<boolean> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return false;
  try {
    await env.DB.prepare('UPDATE feedback SET issue_attempts = issue_attempts + 1 WHERE id = ?1').bind(record.id).run();
    const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'union-dues-manual-chat',
        'Content-Type': 'application/json',
      },
      // claude ラベルは付けない（人が読んで判断してから付ける）
      body: JSON.stringify({
        title: feedbackIssueTitle(record.message),
        body: feedbackIssueBody(record),
        labels: ['feedback'],
      }),
    });
    if (!response.ok) {
      console.error(`[Feedback] Issue creation failed: id=${record.id} status=${response.status}`);
      return false;
    }
    const issue = (await response.json()) as { number?: unknown };
    if (typeof issue.number !== 'number') {
      console.error(`[Feedback] Issue response has no number: id=${record.id}`);
      return false;
    }
    await env.DB.prepare('UPDATE feedback SET issue_number = ?1 WHERE id = ?2').bind(issue.number, record.id).run();
    return true;
  } catch (error) {
    console.error(`[Feedback] Issue creation error: id=${record.id}`, error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

/** 保存した要望を id で読んで Issue を作る（応答を返したあとに動かす） */
export async function createIssueById(env: FeedbackEnv, id: number): Promise<void> {
  const record = await env.DB.prepare(
    'SELECT id, client_id, category, message, screen, app_version, created_at FROM feedback WHERE id = ?1'
  )
    .bind(id)
    .first<FeedbackRecord>();
  if (record) await createIssue(env, record);
}

/** Issue がまだない要望を再送する（cron） */
export async function retryPendingIssues(env: FeedbackEnv): Promise<void> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return;
  const { results } = await env.DB.prepare(
    `SELECT id, client_id, category, message, screen, app_version, created_at FROM feedback
     WHERE issue_number IS NULL AND issue_attempts < ?1 ORDER BY id LIMIT ?2`
  )
    .bind(MAX_ISSUE_ATTEMPTS, RETRY_BATCH)
    .all<FeedbackRecord>();
  let created = 0;
  for (const record of results) {
    if (await createIssue(env, record)) created++;
  }
  console.log(`[Feedback] Retried ${results.length} pending, created ${created}`);
}

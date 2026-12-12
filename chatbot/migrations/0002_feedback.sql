-- 改善要望（POST /feedback）
-- 適用: chatbot/ で npx wrangler d1 migrations apply union-dues-manual-chat --remote
-- （main に入ると GitHub Actions のデプロイが自動で適用する）

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL,
  category TEXT NOT NULL, -- bug / improvement / other
  message TEXT NOT NULL,
  screen TEXT,
  app_version TEXT,
  created_at INTEGER NOT NULL, -- ミリ秒（UTC）
  issue_number INTEGER, -- GitHub Issue の番号。NULL は未作成
  issue_attempts INTEGER NOT NULL DEFAULT 0 -- Issue 作成を試した回数
);

CREATE INDEX IF NOT EXISTS idx_feedback_client_created ON feedback (client_id, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_pending ON feedback (issue_number, issue_attempts);

import { MANIFEST_JSON, PWA_HTML } from "./pwa";

interface Env {
  DB: D1Database;
  SYNC_TOKEN: string;
}

interface BackupLookup {
  id: string;
  text: string;
  context: string | null;
  explanation: string;
  createdAt: number;
}

interface BackupTurn {
  lookupId: string;
  seq: number;
  role: string;
  content: string;
}

interface BackupWordFlag {
  normText: string;
  starred: boolean;
  eudicSynced: boolean;
  updatedAt: number;
}

interface SyncPayload {
  lookups?: BackupLookup[];
  turns?: BackupTurn[];
  wordFlags?: BackupWordFlag[];
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    },
  });
}

function unauthorized(): Response {
  return json({ error: "Invalid or missing Sync Token" }, 401);
}

function checkAuth(request: Request, env: Env): boolean {
  const expected = (env.SYNC_TOKEN || "").trim();
  if (!expected) return false;
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : auth.trim();
  if (token.length !== expected.length) return false;
  // Constant-time comparison
  let diff = 0;
  for (let i = 0; i < token.length; i++) {
    diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/** 轻量间隔重复调度：1=忘了(10分钟)，2=模糊(1天或当前间隔×1.2)，3=记得(递增间隔) */
function nextSchedule(
  prev: { reps: number; interval_days: number; ease: number } | null,
  rating: number,
  nowMs: number,
) {
  let reps = prev?.reps ?? 0;
  let interval = prev?.interval_days ?? 0;
  let ease = prev?.ease ?? 2.5;
  const dayMs = 86_400_000;

  if (rating <= 1) {
    reps = 0;
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
    return { reps, interval_days: interval, ease, due_at: nowMs + 10 * 60_000 };
  }
  if (rating === 2) {
    reps = Math.max(1, reps);
    interval = interval <= 0 ? 1 : Math.max(1, Number((interval * 1.2).toFixed(2)));
    ease = Math.max(1.3, ease - 0.1);
    return { reps, interval_days: interval, ease, due_at: nowMs + Math.round(interval * dayMs) };
  }
  reps += 1;
  if (reps === 1) interval = 1;
  else if (reps === 2) interval = 4;
  else interval = Number((Math.max(1, interval) * ease).toFixed(2));
  ease = Math.min(3.0, ease + 0.1);
  return { reps, interval_days: interval, ease, due_at: nowMs + Math.round(interval * dayMs) };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        },
      });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && (path === "/" || path === "/index.html")) {
      return new Response(PWA_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (request.method === "GET" && path === "/manifest.webmanifest") {
      return new Response(MANIFEST_JSON, {
        headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
      });
    }

    if (!path.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    if (!checkAuth(request, env)) {
      return unauthorized();
    }

    try {
      if (request.method === "GET" && path === "/api/ping") {
        const now = Date.now();
        const lookups = await env.DB.prepare("SELECT COUNT(*) as c FROM lookups").first<{ c: number }>();
        const vocab = await env.DB.prepare("SELECT COUNT(*) as c FROM word_flags WHERE starred = 1").first<{ c: number }>();
        const due = await env.DB.prepare(
          `SELECT COUNT(*) as c
             FROM word_flags wf
             LEFT JOIN review_state rs ON rs.norm_text = wf.norm_text
            WHERE wf.starred = 1 AND COALESCE(rs.due_at, 0) <= ?1`,
        )
          .bind(now)
          .first<{ c: number }>();
        return json({
          ok: true,
          lookups: lookups?.c ?? 0,
          vocab: vocab?.c ?? 0,
          due: due?.c ?? 0,
        });
      }

      if (request.method === "POST" && path === "/api/sync") {
        const body = (await request.json()) as SyncPayload;
        const stmts: D1PreparedStatement[] = [];

        for (const item of body.lookups ?? []) {
          stmts.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO lookups (id, text, context, explanation, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
            ).bind(item.id, item.text, item.context ?? null, item.explanation, item.createdAt),
          );
        }

        for (const turn of body.turns ?? []) {
          stmts.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO turns (lookup_id, seq, role, content)
               VALUES (?1, ?2, ?3, ?4)`,
            ).bind(turn.lookupId, turn.seq, turn.role, turn.content),
          );
        }

        for (const flag of body.wordFlags ?? []) {
          const norm = flag.normText.trim().toLowerCase();
          if (!norm) continue;
          stmts.push(
            env.DB.prepare(
              `INSERT INTO word_flags (norm_text, starred, eudic_synced, updated_at)
               VALUES (?1, ?2, ?3, ?4)
               ON CONFLICT(norm_text) DO UPDATE SET
                 starred = CASE WHEN excluded.updated_at >= word_flags.updated_at THEN excluded.starred ELSE word_flags.starred END,
                 eudic_synced = MAX(word_flags.eudic_synced, excluded.eudic_synced),
                 updated_at = MAX(word_flags.updated_at, excluded.updated_at)`,
            ).bind(norm, flag.starred ? 1 : 0, flag.eudicSynced ? 1 : 0, flag.updatedAt),
          );
        }

        // D1 batch 单批上限防超限，按 100 条分片提交。
        for (let i = 0; i < stmts.length; i += 100) {
          await env.DB.batch(stmts.slice(i, i + 100));
        }

        const lookupsRes = await env.DB.prepare(
          "SELECT id, text, context, explanation, created_at FROM lookups ORDER BY created_at ASC",
        ).all();
        const turnsRes = await env.DB.prepare(
          "SELECT lookup_id, seq, role, content FROM turns ORDER BY lookup_id, seq ASC",
        ).all();
        const flagsRes = await env.DB.prepare(
          "SELECT norm_text, starred, eudic_synced, updated_at FROM word_flags ORDER BY norm_text ASC",
        ).all();

        return json({
          lookups: (lookupsRes.results || []).map((r: Record<string, unknown>) => ({
            id: r.id,
            text: r.text,
            context: r.context ?? null,
            explanation: r.explanation,
            createdAt: r.created_at,
          })),
          turns: (turnsRes.results || []).map((r: Record<string, unknown>) => ({
            lookupId: r.lookup_id,
            seq: r.seq,
            role: r.role,
            content: r.content,
          })),
          wordFlags: (flagsRes.results || []).map((r: Record<string, unknown>) => ({
            normText: r.norm_text,
            starred: Boolean(r.starred),
            eudicSynced: Boolean(r.eudic_synced),
            updatedAt: r.updated_at,
          })),
        });
      }

      if (request.method === "GET" && path === "/api/review/due") {
        const now = Date.now();
        const includeAll = url.searchParams.get("all") === "1";

        const dueCountRow = await env.DB.prepare(
          `SELECT COUNT(*) as c
             FROM word_flags wf
             LEFT JOIN review_state rs ON rs.norm_text = wf.norm_text
            WHERE wf.starred = 1 AND COALESCE(rs.due_at, 0) <= ?1`,
        )
          .bind(now)
          .first<{ c: number }>();

        const sql = includeAll
          ? `SELECT wf.norm_text as normText, l.id, l.text, l.context, l.explanation, l.created_at as createdAt,
                    COALESCE(rs.reps, 0) as reps, COALESCE(rs.due_at, 0) as dueAt
               FROM word_flags wf
               INNER JOIN lookups l ON l.rowid = (
                 SELECT l2.rowid FROM lookups l2
                  WHERE LOWER(TRIM(l2.text)) = wf.norm_text
                  ORDER BY (l2.context IS NOT NULL AND TRIM(l2.context) != '') DESC, l2.created_at DESC
                  LIMIT 1
               )
               LEFT JOIN review_state rs ON rs.norm_text = wf.norm_text
              WHERE wf.starred = 1
              ORDER BY COALESCE(rs.due_at, 0) ASC, l.created_at DESC
              LIMIT 50`
          : `SELECT wf.norm_text as normText, l.id, l.text, l.context, l.explanation, l.created_at as createdAt,
                    COALESCE(rs.reps, 0) as reps, COALESCE(rs.due_at, 0) as dueAt
               FROM word_flags wf
               INNER JOIN lookups l ON l.rowid = (
                 SELECT l2.rowid FROM lookups l2
                  WHERE LOWER(TRIM(l2.text)) = wf.norm_text
                  ORDER BY (l2.context IS NOT NULL AND TRIM(l2.context) != '') DESC, l2.created_at DESC
                  LIMIT 1
               )
               LEFT JOIN review_state rs ON rs.norm_text = wf.norm_text
              WHERE wf.starred = 1 AND COALESCE(rs.due_at, 0) <= ?1
              ORDER BY COALESCE(rs.due_at, 0) ASC, l.created_at DESC
              LIMIT 30`;

        const res = includeAll
          ? await env.DB.prepare(sql).all()
          : await env.DB.prepare(sql).bind(now).all();

        return json({
          dueCount: dueCountRow?.c ?? 0,
          cards: res.results || [],
        });
      }

      if (request.method === "POST" && path === "/api/review/rate") {
        const body = (await request.json()) as { normText?: string; rating?: number };
        const norm = (body.normText || "").trim().toLowerCase();
        const rating = Number(body.rating || 1);
        if (!norm) return json({ error: "Missing normText" }, 400);

        const prev = await env.DB.prepare(
          "SELECT reps, interval_days, ease FROM review_state WHERE norm_text = ?1",
        )
          .bind(norm)
          .first<{ reps: number; interval_days: number; ease: number }>();

        const now = Date.now();
        const next = nextSchedule(prev, rating, now);

        await env.DB.prepare(
          `INSERT INTO review_state (norm_text, reps, interval_days, ease, due_at, last_reviewed_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(norm_text) DO UPDATE SET
             reps = excluded.reps,
             interval_days = excluded.interval_days,
             ease = excluded.ease,
             due_at = excluded.due_at,
             last_reviewed_at = excluded.last_reviewed_at`,
        )
          .bind(norm, next.reps, next.interval_days, next.ease, next.due_at, now)
          .run();

        return json({ ok: true, next });
      }

      if (request.method === "GET" && path === "/api/history") {
        const q = (url.searchParams.get("q") || "").trim();
        const starred = url.searchParams.get("starred") === "1";
        const pattern = q ? `%${q}%` : null;

        const sql = starred
          ? `SELECT l.id, l.text, l.context, l.explanation, 1 as starred, COALESCE(wf.eudic_synced, 0) as eudicSynced, l.created_at as createdAt
               FROM lookups l
               INNER JOIN word_flags wf ON wf.norm_text = LOWER(TRIM(l.text)) AND wf.starred = 1
              WHERE (?1 IS NULL OR l.text LIKE ?1)
                AND l.rowid = (
                  SELECT l2.rowid FROM lookups l2
                   WHERE LOWER(TRIM(l2.text)) = LOWER(TRIM(l.text))
                   ORDER BY l2.created_at DESC, l2.rowid DESC
                   LIMIT 1
                )
              ORDER BY l.created_at DESC
              LIMIT 200`
          : `SELECT l.id, l.text, l.context, l.explanation, COALESCE(wf.starred, 0) as starred, COALESCE(wf.eudic_synced, 0) as eudicSynced, l.created_at as createdAt
               FROM lookups l
               LEFT JOIN word_flags wf ON wf.norm_text = LOWER(TRIM(l.text))
              WHERE (?1 IS NULL OR l.text LIKE ?1)
              ORDER BY l.created_at DESC
              LIMIT 200`;

        const res = await env.DB.prepare(sql).bind(pattern).all();
        return json({
          items: (res.results || []).map((r: Record<string, unknown>) => ({
            ...r,
            starred: Boolean(r.starred),
            eudicSynced: Boolean(r.eudicSynced),
          })),
        });
      }

      if (request.method === "POST" && path === "/api/star") {
        const body = (await request.json()) as { text?: string; starred?: boolean };
        const norm = (body.text || "").trim().toLowerCase();
        if (!norm) return json({ error: "Missing text" }, 400);
        const now = Date.now();
        const starred = body.starred ? 1 : 0;
        await env.DB.prepare(
          `INSERT INTO word_flags (norm_text, starred, eudic_synced, updated_at)
           VALUES (?1, ?2, 0, ?3)
           ON CONFLICT(norm_text) DO UPDATE SET
             starred = excluded.starred,
             updated_at = excluded.updated_at`,
        )
          .bind(norm, starred, now)
          .run();
        return json({ ok: true, starred: Boolean(starred) });
      }

      if (request.method === "GET" && path === "/api/tts") {
        const text = (url.searchParams.get("text") || "").trim();
        const accent = (url.searchParams.get("accent") || "us").toLowerCase();
        const words = text.split(/\s+/).filter(Boolean);
        const eligible =
          text.length > 0 &&
          text.length <= 40 &&
          words.length >= 1 &&
          words.length <= 3 &&
          /[A-Za-z]/.test(text) &&
          /^[A-Za-z\s'\u2019-]+$/.test(text);
        if (!eligible) {
          return json({ error: "Not eligible for dictionary audio" }, 400);
        }
        const voiceType = accent === "uk" ? "1" : "2";
        const upstream = await fetch(
          `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(words.join(" "))}&type=${voiceType}`,
          { headers: { "User-Agent": "Glossa/1.0" } },
        );
        if (!upstream.ok) {
          return json({ error: "Upstream audio unavailable" }, 502);
        }
        const ct = (upstream.headers.get("Content-Type") || "").toLowerCase();
        if (!ct.includes("audio") && !ct.includes("octet-stream")) {
          return json({ error: "Invalid audio response" }, 502);
        }
        const buf = await upstream.arrayBuffer();
        if (buf.byteLength < 512) {
          return json({ error: "Empty audio response" }, 502);
        }
        return new Response(buf, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "public, max-age=604800",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }

      if (request.method === "POST" && path === "/api/delete") {
        const body = (await request.json()) as { id?: string };
        const id = (body.id || "").trim();
        if (!id) return json({ error: "Missing id" }, 400);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM turns WHERE lookup_id = ?1").bind(id),
          env.DB.prepare("DELETE FROM lookups WHERE id = ?1").bind(id),
        ]);
        return json({ ok: true });
      }

      if (request.method === "POST" && path === "/api/clear") {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM turns"),
          env.DB.prepare("DELETE FROM lookups"),
          env.DB.prepare("DELETE FROM word_flags"),
          env.DB.prepare("DELETE FROM review_state"),
        ]);
        return json({ ok: true });
      }

      if (request.method === "GET" && path.startsWith("/api/history/")) {
        const id = decodeURIComponent(path.slice("/api/history/".length));
        const row = await env.DB.prepare(
          `SELECT l.id, l.text, l.context, l.explanation, l.created_at as createdAt,
                  COALESCE(wf.starred, 0) as starred,
                  COALESCE(wf.eudic_synced, 0) as eudicSynced,
                  (SELECT COUNT(*) FROM lookups l2 WHERE LOWER(TRIM(l2.text)) = LOWER(TRIM(l.text))) as lookupCount
             FROM lookups l
             LEFT JOIN word_flags wf ON wf.norm_text = LOWER(TRIM(l.text))
            WHERE l.id = ?1`,
        )
          .bind(id)
          .first<Record<string, unknown>>();
        if (!row) return json({ detail: null });
        const turnsRes = await env.DB.prepare(
          "SELECT role, content FROM turns WHERE lookup_id = ?1 ORDER BY seq ASC",
        )
          .bind(id)
          .all();
        return json({
          detail: {
            ...row,
            starred: Boolean(row.starred),
            eudicSynced: Boolean(row.eudicSynced),
            turns: turnsRes.results || [],
          },
        });
      }

      return json({ error: "Not found" }, 404);
    } catch (e) {
      return json({ error: String(e) }, 500);
    }
  },
};

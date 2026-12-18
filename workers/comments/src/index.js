/**
 * Minimal Cloudflare Worker + D1 comment backend for Map1e-Suk1's Fuwari blog.
 * Endpoints:
 *   GET    /api/comments?path=/posts/xxx
 *   POST   /api/comments
 *   DELETE /api/comments/:id   (requires header: X-Admin-Token or Authorization: Bearer <ADMIN_TOKEN>)
 */

const DEFAULT_ALLOWED_ORIGINS = [
	"https://map1e-suk1.github.io",
	"http://localhost:4321",
	"http://127.0.0.1:4321",
];

function getCorsHeaders(request, env) {
	const origin = request.headers.get("Origin") || "";
	const extra = (env.ALLOWED_ORIGIN || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	const allowed = [...DEFAULT_ALLOWED_ORIGINS, ...extra];
	const allowOrigin = allowed.includes(origin) ? origin : allowed[0];

	return {
		"Access-Control-Allow-Origin": allowOrigin,
		"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Token",
		"Access-Control-Max-Age": "86400",
		Vary: "Origin",
	};
}

function json(data, status, corsHeaders) {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			...corsHeaders,
		},
	});
}

function normalizePath(raw) {
	const p = String(raw || "/").trim();
	if (!p.startsWith("/")) return `/${p}`.replace(/\/+$/, "") || "/";
	return p.replace(/\/+$/, "") || "/";
}

function safeWebsite(raw) {
	const s = String(raw || "").trim();
	if (!s) return "";
	try {
		const u = new URL(s.startsWith("http") ? s : `https://${s}`);
		if (u.protocol === "http:" || u.protocol === "https:") {
			return u.toString();
		}
	} catch {
		return "";
	}
	return "";
}

async function sha256Hex(str) {
	const bytes = new TextEncoder().encode(str);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

function readAdminToken(request) {
	const direct = request.headers.get("X-Admin-Token")?.trim();
	if (direct) return direct;
	const auth = request.headers.get("Authorization") || "";
	const m = auth.match(/^Bearer\s+(.+)$/i);
	return m ? m[1].trim() : "";
}

function timingSafeEqual(a, b) {
	if (!a || !b || a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

export default {
	async fetch(request, env) {
		const corsHeaders = getCorsHeaders(request, env);

		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: corsHeaders });
		}

		const url = new URL(request.url);
		const pathname = url.pathname.replace(/\/+$/, "") || "/";

		// Health check
		if (request.method === "GET" && pathname === "/") {
			return json({ ok: true, service: "blog-comments" }, 200, corsHeaders);
		}

		// GET /api/comments?path=/posts/xxx
		if (request.method === "GET" && pathname === "/api/comments") {
			const postPath = normalizePath(url.searchParams.get("path"));
			const { results } = await env.DB.prepare(
				`SELECT id, path, parent_id, nick, email_hash, website, content, is_admin, created_at
				 FROM comments
				 WHERE path = ?
				 ORDER BY created_at ASC, id ASC`,
			)
				.bind(postPath)
				.all();

			return json(
				{
					path: postPath,
					count: results.length,
					comments: results,
				},
				200,
				corsHeaders,
			);
		}

		// POST /api/comments
		if (request.method === "POST" && pathname === "/api/comments") {
			let body;
			try {
				body = await request.json();
			} catch {
				return json({ error: "请求格式不正确" }, 400, corsHeaders);
			}

			const postPath = normalizePath(body.path);
			const nick = String(body.nick || "").trim();
			const email = String(body.email || "").trim().toLowerCase();
			const website = safeWebsite(body.website);
			const content = String(body.content || "").trim();
			const rawParent = body.parent_id;
			const parentId =
				rawParent !== null && rawParent !== undefined && rawParent !== ""
					? Number(rawParent)
					: null;

			if (!nick || nick.length > 40) {
				return json({ error: "请填写 1~40 字的昵称" }, 400, corsHeaders);
			}
			if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
				return json({ error: "请填写有效的邮箱地址" }, 400, corsHeaders);
			}
			if (!content || content.length > 2000) {
				return json({ error: "评论内容需在 1~2000 字之间" }, 400, corsHeaders);
			}
			if (parentId !== null && (!Number.isInteger(parentId) || parentId <= 0)) {
				return json({ error: "无效的回复目标" }, 400, corsHeaders);
			}

			if (parentId !== null) {
				const parent = await env.DB.prepare(
					"SELECT id FROM comments WHERE id = ? AND path = ?",
				)
					.bind(parentId, postPath)
					.first();
				if (!parent) {
					return json({ error: "被回复的评论不存在" }, 404, corsHeaders);
				}
			}

			const emailHash = await sha256Hex(email);
			const now = Date.now();

			// Simple rate limit: same email_hash cannot post twice within 10s
			const recent = await env.DB.prepare(
				"SELECT id FROM comments WHERE email_hash = ? AND created_at > ? LIMIT 1",
			)
				.bind(emailHash, now - 10_000)
				.first();
			if (recent) {
				return json({ error: "发送太快了，请稍后再试" }, 429, corsHeaders);
			}

			const token = readAdminToken(request);
			const isAdmin =
				env.ADMIN_TOKEN && timingSafeEqual(token, String(env.ADMIN_TOKEN))
					? 1
					: 0;

			const res = await env.DB.prepare(
				`INSERT INTO comments (path, parent_id, nick, email_hash, website, content, is_admin, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(postPath, parentId, nick, emailHash, website, content, isAdmin, now)
				.run();

			return json(
				{
					ok: true,
					comment: {
						id: res.meta.last_row_id,
						path: postPath,
						parent_id: parentId,
						nick,
						email_hash: emailHash,
						website,
						content,
						is_admin: isAdmin,
						created_at: now,
					},
				},
				201,
				corsHeaders,
			);
		}

		// DELETE /api/comments/:id (admin only)
		const delMatch = pathname.match(/^\/api\/comments\/(\d+)$/);
		if (request.method === "DELETE" && delMatch) {
			const token = readAdminToken(request);
			if (!env.ADMIN_TOKEN || !timingSafeEqual(token, String(env.ADMIN_TOKEN))) {
				return json({ error: "需要管理员密钥" }, 401, corsHeaders);
			}
			const id = Number(delMatch[1]);
			await env.DB.prepare("DELETE FROM comments WHERE id = ? OR parent_id = ?")
				.bind(id, id)
				.run();
			return json({ ok: true, deleted_id: id }, 200, corsHeaders);
		}

		return json({ error: "Not Found" }, 404, corsHeaders);
	},
};

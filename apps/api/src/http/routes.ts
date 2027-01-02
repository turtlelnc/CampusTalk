import type { Router, Request, Response } from "express";
import type { User } from "@prisma/client";
import { z } from "zod";
import { check, expose } from "../core.js";
import { trackOperation } from "../operations.js";
import * as c from "../shared.js";
const errors: Record<number, string> = {
	400: "请求格式错误",
	401: "请重新登录",
	403: "没有访问权限",
	404: "资源不存在",
	409: "状态或版本冲突",
	410: "请重新加载快照",
	413: "文件过大",
	422: "参数校验失败",
	429: "请求过于频繁",
	500: "服务器异常",
	502: "上游异常，请核实执行状态",
	503: "服务未配置或暂不可用",
	504: "请求超时",
};
export function fail(res: Response, status: number, code: string) {
	res.status(status).json({
		ok: false,
		...res.locals.ids,
		error: {
			code,
			message:
				code === "INVALID_WORKBOOK"
					? "请上传含账号列的 .xlsx 表格，最多 50 名教师，不含公式"
					: code === "DUPLICATE_TEACHER"
						? "表中账号重复或已被注册，请核对"
						: code === "SCHOOL_NOT_LINKED"
							? "请先绑定已接入工作台的学校"
							: code === "INVALID_INVITE"
								? "邀请码无效、已使用或已过期"
								: errors[status],
			retryable: status === 429,
		},
	});
}
export function pagination(req: Request) {
	return z
		.strictObject({
			limit: z.coerce.number().int().min(1).max(100).default(50),
			cursor: c.id.optional(),
		})
		.parse(req.query);
}
export function page(req: Request, items: object[]) {
	const { cursor, limit } = pagination(req);
	const index = cursor
		? items.findIndex((x) => (x as { id: string }).id === cursor) + 1
		: 0;
	check(!cursor || index > 0, 400);
	const rows = items.slice(index, index + limit);
	return {
		items: rows,
		next_cursor:
			index + limit < items.length ? (rows.at(-1) as { id: string }).id : null,
	};
}
export function snapshot(r: Parameters<typeof expose>[0]) {
	const data = expose(r),
		s = r.body as unknown as import("../events.js").State;
	if (r.kind === "task")
		return {
			...data,
			last_seq: s.seq,
			runtime_status: s.status,
			status:
				s.session_protocol && s.status === "awaiting_approval"
					? "waiting_approval"
					: s.status,
		};
	if (r.kind === "space")
		return { ...data, name: (r.body as { title: string }).title };
	return data;
}
export function ok(res: Response, data: unknown, status = 200) {
	res.status(status).json({ ok: true, ...res.locals.ids, data });
}
export type Handler = (
	u: User,
	id: string,
	req: Request,
	res: Response,
) => unknown;
export function routes(router: Router) {
	function route(
		method: "get" | "post" | "patch" | "delete",
		path: string,
		fn: Handler,
		status = 200,
	) {
		router[method](path, async (req, res) => {
			const data = await trackOperation(() =>
				fn(res.locals.user, String(req.params.id ?? ""), req, res),
			);
			if (!res.headersSent) ok(res, data, status);
		});
	}
	return { router, route };
}
export type Routes = ReturnType<typeof routes>;

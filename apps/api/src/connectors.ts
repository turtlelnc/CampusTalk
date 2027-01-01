import { z } from "zod";
import { check, open } from "./core.js";
import { type connectorKind, extension } from "./shared.js";
export type Kind = z.infer<typeof connectorKind>;
export type Connection = { kind: Kind; url: string; secret?: string };
const fixed: Partial<Record<Kind, string>> = {
	Feishu: "https://open.feishu.cn/open-apis/drive/v1/files?page_size=20",
	DingTalk: "https://api.dingtalk.com/v1.0/contact/users/me",
	Notion: "https://api.notion.com/v1/search",
};
export function destination(kind: Kind, url: string) {
	const preset = fixed[kind];
	if (preset) {
		check(!url || url === preset, 422);
		return preset;
	}
	const parsed = z.url().parse(url);
	const u = new URL(parsed);
	check(
		u.protocol === "https:" &&
			!u.username &&
			!u.password &&
			!u.hash &&
			!u.search &&
			(process.env.CT_CONNECTOR_URLS ?? "").split(",").includes(parsed),
		403,
		"UNTRUSTED_ENDPOINT",
	);
	return parsed;
}
async function read(url: string, init: RequestInit, limit: number) {
	const response = await fetch(url, {
		...init,
		redirect: "error",
		signal: AbortSignal.timeout(10000),
	});
	check(response.ok && response.body, 502);
	const reader = response.body.getReader(),
		decoder = new TextDecoder();
	let text = "",
		bytes = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			bytes += value.length;
			check(bytes <= limit, 413);
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		await reader.cancel();
	}
}
export async function query(school: string, c: Connection) {
	const url = destination(c.kind, c.url);
	const token = c.secret
		? open(c.secret, JSON.stringify([school, c.kind, url]))
		: "";
	const headers: Record<string, string> = {
		Accept: "application/json,text/plain,text/csv,text/calendar",
	};
	if (token) {
		if (c.kind === "DingTalk") headers["x-acs-dingtalk-access-token"] = token;
		else headers.Authorization = "Bearer " + token;
	}
	let body: string | undefined;
	if (c.kind === "Notion") {
		headers["Notion-Version"] = "2022-06-28";
		body = JSON.stringify({ page_size: 10 });
	}
	if (c.kind === "GraphQL")
		body = JSON.stringify({ query: "query CampusTalk { campusSummary }" });
	if (body) headers["Content-Type"] = "application/json";
	const content = await read(
		url,
		{ headers, method: body ? "POST" : "GET", body },
		524288,
	);
	if (c.kind === "Feishu") check(JSON.parse(content).code === 0, 502);
	return {
		content: (token ? content.replaceAll(token, "[redacted]") : content).slice(
			0,
			12000,
		),
	};
}
const manifest = extension.omit({ enabled: true });
export async function catalog(source: string) {
	const git = /^https:\/\/github\.com\/([\w-][\w.-]*)\/([\w-][\w.-]*)\/?$/.exec(
		source,
	);
	const items = [];
	if (git) {
		const base =
			"https://raw.githubusercontent.com/" + git[1] + "/" + git[2] + "/HEAD/";
		const list = await read(base + "list.md", {}, 32768);
		const names = [
			...new Set(
				list
					.split(/\r?\n/)
					.map((x) => x.trim().replace(/^[-*] /, ""))
					.filter((x) => x && !x.startsWith("#")),
			),
		];
		check(
			names.length <= 48 &&
				names.every((x) => /^[\p{L}\p{N}_-]{1,64}$/u.test(x)),
			422,
		);
		for (let i = 0; i < names.length; i += 4) {
			items.push(
				...(await Promise.all(
					names.slice(i, i + 4).map(async (name) => {
						const entry = manifest.parse(
							JSON.parse(
								await read(
									base + encodeURIComponent(name) + "/plugin.json",
									{},
									16384,
								),
							),
						);
						check(entry.name === name, 422);
						return entry;
					}),
				)),
			);
		}
	} else {
		check(
			(process.env.CT_INDEX_URLS ?? "").split(",").includes(source) &&
				source.startsWith("https://"),
			403,
		);
		items.push(
			...z
				.array(manifest)
				.max(48)
				.parse(JSON.parse(await read(source, {}, 131072))),
		);
	}
	return { items: items.map((item) => ({ ...item, enabled: false })) };
}

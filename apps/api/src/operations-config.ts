// Keep startup errors safe for journald and container logs. In particular,
// URL parsing errors from Node can include the original password or token.
export class ConfigurationError extends Error {}
function requireSetting(ok: unknown, name: string): asserts ok {
	if (!ok) throw new ConfigurationError(`Check ${name}`);
}
function secureEndpoint(raw: string, name: string) {
	const url = URL.parse(raw);
	requireSetting(
		url &&
			url.protocol === "https:" &&
			!url.username &&
			!url.password &&
			!url.hash &&
			!url.search &&
			raw === raw.trim(),
		name,
	);
}

export function serverSettings(env: NodeJS.ProcessEnv) {
	const production = env.NODE_ENV === "production";
	requireSetting(
		!env.NODE_ENV ||
			["development", "test", "production"].includes(env.NODE_ENV),
		"NODE_ENV",
	);
	const port = Number(env.PORT || 3001);
	requireSetting(Number.isInteger(port) && port >= 1 && port <= 65535, "PORT");
	const host = env.CT_BIND_HOST || undefined;
	requireSetting(
		!host || ["127.0.0.1", "0.0.0.0", "::1"].includes(host),
		"CT_BIND_HOST",
	);
	requireSetting(
		!env.CT_SCHOOL_ID || !host || host === "127.0.0.1",
		"CT_BIND_HOST",
	);
	const origin = env.FRONTEND_ORIGIN;
	requireSetting(
		origin &&
			URL.parse(origin)?.origin === origin &&
			(origin.startsWith("https://") ||
				(!production && origin.startsWith("http://"))),
		"FRONTEND_ORIGIN",
	);
	requireSetting(
		env.APP_SECRET && env.APP_SECRET.trim().length >= 32,
		"APP_SECRET",
	);
	requireSetting(
		env.ENCRYPTION_KEY && /^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY),
		"ENCRYPTION_KEY",
	);
	const database = URL.parse(env.DATABASE_URL ?? "");
	requireSetting(
		database &&
			database.protocol === "mysql:" &&
			database.hostname &&
			database.pathname.length > 1 &&
			!database.hash,
		"DATABASE_URL",
	);
	if (production) {
		requireSetting(
			env.APP_SECRET.toLowerCase() !== env.ENCRYPTION_KEY.toLowerCase(),
			"APP_SECRET and ENCRYPTION_KEY",
		);
		let databaseUser = "";
		try {
			databaseUser = decodeURIComponent(database.username ?? "");
		} catch {
			databaseUser = "";
		}
		requireSetting(
			databaseUser &&
				database.password &&
				databaseUser.toLowerCase() !== "root",
			"DATABASE_URL",
		);
		const pool = {
			connection_limit: 5,
			pool_timeout: 5,
			connect_timeout: 5,
			socket_timeout: 30,
		};
		for (const [key, fallback] of Object.entries(pool)) {
			const values = database.searchParams.getAll(key);
			requireSetting(
				!values.length ||
					(values.length === 1 && /^[1-9]\d{0,4}$/.test(values[0])),
				`DATABASE_URL ${key}`,
			);
			if (!values.length) database.searchParams.set(key, String(fallback));
		}
		requireSetting(
			!env.MSH_PUBLISH || ["true", "false"].includes(env.MSH_PUBLISH),
			"MSH_PUBLISH",
		);
		requireSetting(
			env.MSH_PUBLISH !== "true" || env.MSH_BASE_URL,
			"MSH_BASE_URL",
		);
		for (const provider of ["OPENAI", "DEEPSEEK", "QWEN", "COMPATIBLE"]) {
			const key = env[`${provider}_API_KEY`]?.trim();
			const model = env[`${provider}_MODEL`]?.trim();
			requireSetting(
				Boolean(key) === Boolean(model),
				`${provider}_API_KEY and ${provider}_MODEL`,
			);
			if (provider === "COMPATIBLE" && key)
				requireSetting(env.COMPATIBLE_BASE_URL, "COMPATIBLE_BASE_URL");
			const base = env[`${provider}_BASE_URL`];
			if (base) secureEndpoint(base, `${provider}_BASE_URL`);
		}
		for (const name of [
			"MSH_BASE_URL",
			"MC_BASE_URL",
			"CT_MODEL_URLS",
			"CT_CONNECTOR_URLS",
			"CT_INDEX_URLS",
		]) {
			if (env[name])
				for (const raw of env[name].split(",")) secureEndpoint(raw, name);
		}
	}
	return {
		port,
		host: env.CT_SCHOOL_ID ? "127.0.0.1" : host,
		databaseUrl: database.href,
	};
}

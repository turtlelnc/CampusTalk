import {
	cpSync,
	existsSync,
	readFileSync,
	writeFileSync,
	mkdirSync,
	symlinkSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { fileURLToPath } from "node:url";

// Keep native sources, secrets and databases untouched. Build a separate service.
const system = z.enum(["MSH", "MC"]).parse(process.argv[2]);
const cfg = process.env,
	msh = system === "MSH";
const source = resolve(
	z
		.string()
		.min(1)
		.parse(cfg[system + "_SOURCE"]),
);
const target = resolve(".campus-services", system);
const origin = new URL(z.url().parse(cfg.FRONTEND_ORIGIN));
const base = new URL(z.url().parse(cfg[system + "_BASE_URL"]));
if (
	base.hostname !== origin.hostname ||
	base.hostname !== "127.0.0.1" ||
	!base.port ||
	base.protocol !== "http:" ||
	origin.protocol !== "http:"
)
	throw Error("Local managed services require 127.0.0.1");
const entry = msh ? "server/index.mjs" : "server/app.mjs";
const hook = msh
	? "registerAccountsRoutes(app, ctx);"
	: "registerAuthRoutes(app, ctx);";
let code = readFileSync(join(source, entry), "utf8").replaceAll("\r\n", "\n");
if (
	code.split(hook).length !== 2 ||
	(!msh &&
		!readFileSync(join(source, "server/core.mjs"), "utf8").includes(
			"frame-ancestors 'none'",
		))
)
	throw Error("Unsupported workbench build");
if (msh) {
	// In SSO mode only the actual school administrator may have this role.
	const start = code.indexOf(
		"db.exec(\x60\n  UPDATE users SET is_school_admin=1",
	);
	const end = code.indexOf("\x60);", start);
	if (start < 0 || end < start) throw Error("Unsupported MSH bootstrap");
	code = code.slice(0, start) + code.slice(end + 3);
}
if (!msh) {
	const send = 'res.sendFile(path.join(staticDir, "index.html"))';
	if (!code.includes(send)) throw Error("Unsupported MC static entry");
	code = code.replace(send, 'res.sendFile("index.html", {root:staticDir})');
}
mkdirSync(target, { recursive: true });
for (const f of ["server", "dist", "package.json", "shared"]) {
	if (f === "shared" && !existsSync(join(source, f))) continue;
	cpSync(join(source, f), join(target, f), {
		recursive: true,
		filter: (p) => !/[\\/]\.env/.test(p),
	});
}
if (!existsSync(join(target, "node_modules")))
	symlinkSync(
		join(source, "node_modules"),
		join(target, "node_modules"),
		"junction",
	);
const plugin = fileURLToPath(new URL("./bridge.js", import.meta.url));
writeFileSync(join(target, "server/campus.mjs"), readFileSync(plugin));
writeFileSync(
	join(target, entry),
	'import {mountCampus} from "./campus.mjs";\n' +
		code.replace(hook, "mountCampus(app,ctx);\n" + hook),
);
const child = spawn(process.execPath, ["server/index.mjs"], {
	cwd: target,
	stdio: "inherit",
	env: {
		PATH: cfg.PATH,
		SystemRoot: cfg.SystemRoot,
		TEMP: cfg.TEMP,
		TMP: cfg.TMP,
		HOST: "127.0.0.1",
		PORT: base.port,
		CT_SYSTEM: system,
		CT_SCHOOL_ID: cfg.CT_SCHOOL_ID,
		CT_API:
			"http://127.0.0.1:" + z.coerce.number().int().positive().parse(cfg.PORT),
		CT_ORIGIN: origin.origin,
		CT_PUBLIC_ORIGIN: cfg.CT_PUBLIC_ORIGIN,
		CT_KEY: cfg[system + "_BRIDGE_KEY"],
		APP_SECRET: cfg[system + "_APP_SECRET"],
		DATA_DIR: join(target, "data"),
	},
});
child.on("exit", (code) => {
	process.exitCode = code ?? 1;
});

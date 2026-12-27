import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { createEdge } from "./gateway.js";
if (!existsSync(resolve("../web/dist/index.html")))
	throw Error("Build apps/web first");
createEdge(
	resolve("../web/dist"),
	process.env.CT_PUBLIC_WORKBENCHES === "1",
).listen(38081, "127.0.0.1", () =>
	console.log("CampusTalk HTTPS gateway ready"),
);

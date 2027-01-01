import { EventEmitter } from "node:events";
import type { Response } from "express";
import { expect, test, vi } from "vitest";
import { writeFrame } from "../src/events.js";

test.each(["drain", "close", "timeout"])(
	"SSE releases pressure listeners on %s",
	async (event) => {
		const socket = Object.assign(new EventEmitter(), {
			write: () => false,
			destroy: vi.fn(),
		});
		const wrote = writeFrame(socket as unknown as Response, "frame", 15);
		if (event !== "timeout") socket.emit(event);
		expect(await wrote).toBe(event === "drain");
		expect(socket.eventNames()).toEqual([]);
		expect(socket.destroy).toHaveBeenCalledTimes(event === "timeout" ? 1 : 0);
	},
);

"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";

type Exercise = { key: string; mode: "lesson" | "practice"; statement: string; starterCode: string };
type Attempt = { id: string; code: string; thinking: string };
type Status = "saved" | "refused" | "uncertain";
type Command = { op: "open"; exercise: Exercise } | { op: "take"; key: string } |
	{ op: "settle"; key: string; id: string; status: Status };

function bridge() {
	return (window as unknown as { lh?: { platform: string; gosExercise?: (command: Command) => Promise<Attempt | undefined> } }).lh;
}

export function GosExercise({ exercise, ready, submit }: {
	exercise: Exercise;
	ready: boolean;
	submit(attempt: Attempt, settle: (status: Status) => void): Promise<boolean>;
}) {
	const [available, setAvailable] = useState(false);
	const [opening, setOpening] = useState(false);
	const [error, setError] = useState("");
	const live = useRef({ ready, submit });
	live.current = { ready, submit };
	const key = exercise.key;
	useEffect(() => {
		const desktop = bridge();
		const invoke = desktop?.gosExercise;
		if (!invoke || desktop.platform !== "linux") return;
		setAvailable(true);
		let active = true, taking = false;
		const timer = window.setInterval(async () => {
			if (!live.current.ready || taking) return;
			taking = true;
			try {
				const attempt = await invoke({ op: "take", key });
				if (!attempt) return;
				let settled = false;
				const settle = (status: Status) => {
					if (settled) return;
					settled = true;
					void invoke({ op: "settle", key, id: attempt.id, status }).catch(() => {});
				};
				if (!active || !live.current.ready) { settle("refused"); return; }
				try { if (!await live.current.submit(attempt, settle)) settle("uncertain"); }
				catch { settle("uncertain"); }
			} catch { /* Desktop is closing. */ }
			finally { taking = false; }
		}, 350);
		return () => { active = false; window.clearInterval(timer); };
	}, [key]);
	if (!available) return null;
	return <div className="px-4 py-2">
		<Button variant="outline" size="sm" disabled={!ready || opening} onClick={async () => {
			setError(""); setOpening(true);
			try { await bridge()?.gosExercise?.({ op: "open", exercise }); }
			catch (error) { setError(error instanceof Error ? error.message : String(error)); }
			finally { setOpening(false); }
		}}>Open in Go&apos;s</Button>
		{error && <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>}
	</div>;
}

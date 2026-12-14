/** Resolve on the durable POST acknowledgement, not completion of the tutor turn. */
export function acknowledgeExternalDelivery(
	submit: (accepted: () => void) => Promise<boolean>,
	focusOnSave?: boolean,
): Promise<"saved" | "uncertain"> {
	return new Promise(resolve => {
		void Promise.resolve().then(() => submit(() => {
			resolve("saved");
			if (focusOnSave) {
				const desktop = (window as unknown as { lh?: { focusWindow?: () => Promise<void> } }).lh;
				void desktop?.focusWindow?.().catch(() => {});
			}
		})).then(() => resolve("uncertain"), () => resolve("uncertain"));
	});
}

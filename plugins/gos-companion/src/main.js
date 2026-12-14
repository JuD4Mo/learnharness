const id = "external-go";
const statuses = {
  checking: "Checking Go's…",
  ready: "Go's is ready.",
  missing: "Install Go's or set its executable path below.",
  incompatible: "Update Go's to a build that supports the LearnHarness companion.",
  disabled: "Enable LearnHarness integration in Go's settings.",
  unsupported: "This plugin requires the Linux desktop app.",
};

function button(doc, label) {
  const element = doc.createElement("button");
  element.type = "button";
  element.textContent = label;
  return element;
}

function mountEditor(container, props, ctx, mode) {
  const doc = container.ownerDocument;
  const open = button(doc, "Open in Go's");
  const note = doc.createElement("p");
  note.setAttribute("role", "status");
  const key = JSON.stringify([props.chatId, mode, props.questionId ?? props.problemId]);
  const owner = crypto.randomUUID();
  let active = props.active, connected = false, polling = false, opening = false;
  const call = (name, values = {}) => ctx.call(name, { owner, key, ...values });
  const render = () => { open.disabled = !active || !props.deliverExternal || opening || props.signal.aborted; };
  if (!props.deliverExternal) note.textContent = "This build of LearnHarness does not support external submissions.";
  open.onclick = async () => {
    opening = true; render();
    try {
      await call("open", { exercise: { key, mode, statement: props.input.question ?? props.input.statement, starterCode: props.input.payload.starterCode } });
      connected = true;
      note.textContent = "Edit and submit this exercise in Go's.";
    } catch (error) { note.textContent = error.message; }
    finally { opening = false; render(); }
  };
  const timer = setInterval(async () => {
    if (!active || !connected || polling || props.signal.aborted || !props.deliverExternal) return;
    polling = true;
    try {
      const attempt = await call("take");
      if (!attempt) return;
      let status;
      try {
        status = await props.deliverExternal({ value: attempt.code, thinking: attempt.thinking, focusOnSave: mode === "lesson" });
      } catch { status = "uncertain"; }
      await call("settle", { id: attempt.id, status });
    } catch (error) { note.textContent = error.message; }
    finally { polling = false; }
  }, 350);
  const cleanup = () => { clearInterval(timer); open.onclick = null; };
  props.signal.addEventListener("abort", cleanup, { once: true });
  container.append(open, note);
  render();
  return { update(next) { active = next.active; render(); }, focus() { open.focus(); }, dispose: cleanup };
}

function showCode(container, value) {
  const pre = container.ownerDocument.createElement("pre");
  pre.textContent = String(value);
  container.append(pre);
}

function settings(container, signal, ctx) {
  const doc = container.ownerDocument;
  const panel = doc.createElement("div"), actions = doc.createElement("div");
  panel.className = "gos-companion-settings";
  actions.className = "gos-companion-actions";
  const input = doc.createElement("input"), label = doc.createElement("label");
  const save = button(doc, "Save and check"), check = button(doc, "Check again");
  const message = doc.createElement("p"), detected = doc.createElement("code");
  message.setAttribute("role", "status");
  input.placeholder = "Leave blank to auto-detect";
  input.spellcheck = false;
  label.append("Go's executable path", input);
  actions.append(save, check);
  detected.hidden = true;
  panel.append(label, actions, message, detected);
  container.append(panel);
  async function refresh(operation, args) {
    save.disabled = check.disabled = true;
    message.textContent = statuses.checking;
    message.dataset.state = "checking";
    detected.hidden = true;
    try {
      const result = await ctx.call(operation, args);
      if (signal.aborted) return;
      input.value = result.executablePath;
      message.textContent = statuses[result.state] ?? "Go's status is unavailable.";
      message.dataset.state = result.state;
      detected.textContent = result.detectedPath ?? "";
      detected.hidden = !result.detectedPath;
    } catch (error) {
      if (!signal.aborted) {
        message.textContent = error instanceof Error ? error.message : String(error);
        message.dataset.state = "error";
      }
    }
    finally { save.disabled = check.disabled = false; }
  }
  check.onclick = () => { void refresh("status"); };
  save.onclick = () => { void refresh("configure", { path: input.value }); };
  void refresh("status");
  return () => { check.onclick = save.onclick = null; };
}

export function activate(ctx) {
  ctx.cleanup(ctx.registerQuestionRenderer({ id, supportedContractVersions: [1],
    mountAnswerEditor: (container, props) => mountEditor(container, props, ctx, "lesson"),
    mountAnswered(container, props) {
      showCode(container, props.answer);
      if (props.input.payload.modelSolution) {
        const solution = container.ownerDocument.createElement("details");
        const title = container.ownerDocument.createElement("summary");
        title.textContent = "Model solution";
        solution.append(title);
        showCode(solution, props.input.payload.modelSolution);
        (props.footerContainer ?? container).append(solution);
      }
    },
  }));
  ctx.cleanup(ctx.registerProblemRenderer({ id, supportedContractVersions: [1],
    mountSubmissionEditor: (container, props) => mountEditor(container, props, ctx, "practice"),
    mountSubmitted: (container, props) => showCode(container, props.submission),
  }));
  ctx.cleanup(ctx.registerSettings((container, signal) => settings(container, signal, ctx)));
}

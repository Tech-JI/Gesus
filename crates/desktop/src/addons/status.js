function addonStatus(enabled) {
  const missing = document.readyState === "loading" ? "loading" : "missing";
  function check(applies, read) {
    if (applies == null) return "outside";
    if (!applies) return "off";
    try {
      return read();
    } catch {
      return "unknown";
    }
  }
  const controller = (name) => window[Symbol.for("gesus." + name)];
  const statuses = {
    media_tools: check(enabled.media, () =>
      controller("resources") instanceof Map ? "loaded" : missing,
    ),
    canvas_plus: check(enabled.canvas, () => {
      const live = (name) => controller(name)?.signal?.aborted === false;
      if (!live("canvas") && !live("canvas.theme")) return missing;
      const board = document.getElementById("gesus-dashboard")?.shadowRoot;
      if (board?.querySelector(".refresh[hidden]")) return "original";
      for (const root of [
        board,
        document.getElementById("gesus-plan")?.shadowRoot,
      ]) {
        if (root?.querySelector(".warning:not([hidden])")) return "warning";
      }
      return "loaded";
    }),
    booking_plus: check(enabled.booking, () => {
      if (typeof controller("booking")?.update !== "function") return missing;
      const host = document.getElementById("gesus-booking");
      if (host?.dataset.view === "original") return "original";
      if (host?.shadowRoot?.querySelector(".warning:not([hidden])"))
        return "warning";
      return "loaded";
    }),
    project_plus: check(enabled.project, () => {
      const project = controller("project");
      if (typeof project?.stop !== "function") return missing;
      return project.original ? "original" : "loaded";
    }),
    quick_login: check(enabled.login, () => {
      if (enabled.atlas)
        return typeof controller("atlas") === "function" ? "loaded" : missing;
      const info = controller("quick-login");
      if (!info) return missing;
      if (info.path !== location.pathname) return "skipped";
      return ["skipped", "watching", "selected", "stopped"].includes(info.state)
        ? info.state
        : "unknown";
    }),
  };
  return { href: location.href, statuses };
}

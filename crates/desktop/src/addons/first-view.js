// Installed at document creation. Do not read account data,
// make requests or block navigation while waiting for the full adapter.
function firstView(theme) {
  const canvas = theme !== undefined;
  const key = Symbol.for(
    canvas ? "gesus.canvas.first-view" : "gesus.first-view",
  );
  if (window !== top || document.contentType !== "text/html" || window[key])
    return;
  if (canvas) {
    if (
      location.origin !== "https://oc.sjtu.edu.cn" ||
      new URL(location.href).username ||
      new URL(location.href).password ||
      !/^\/(?:dashboard\/?)?$/.test(location.pathname) ||
      window[Symbol.for("gesus.canvas")]
    )
      return;
  } else if (
    location.origin !== "https://make.sjtu.edu.cn" ||
    location.pathname !== "/"
  )
    return;
  const region = canvas
    ? ':is(#dashboard,#dashboard_page,#DashboardCard_Container,#dashboard_header_container,.ic-Dashboard):not(body, form, :has(form, dialog, [role="dialog"], #header, #right-side, #right-side-wrapper, #gesus-dashboard))'
    : 'main main > :is(section, div):has(a[href="/thdprint/upload"], a[href="/laser/upload"], h1.seq):not(:has(form, input, dialog:not(.announcement-dialog:not([open])), [role="dialog"]))';
  const dark =
    theme === "dark" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = "html:not(:has(input[type=password]))";
  const palette =
    !canvas || theme === "none"
      ? ""
      : `
    ${root}, ${root} :is(body,#application,#wrapper,#main,#content,#right-side-wrapper,#right-side) {
      color-scheme: ${dark ? "dark" : "light"} !important;
      background-color: ${dark ? "#111c2b" : "#f2f6fc"} !important;
      color: ${dark ? "#e3ecff" : "#173157"} !important;
      scrollbar-color: ${dark ? "#adc1dc #111c2b" : "#576d89 #f2f6fc"} !important;
    }`;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`@media screen {
    ${palette}
    ${root} ${region} {
      visibility: hidden !important;
    }
  }`);
  function release() {
    clearTimeout(timer);
    window.removeEventListener("pagehide", release);
    window.navigation?.removeEventListener("navigatesuccess", release);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (s) => s !== sheet,
    );
    delete window[key];
  }
  const timer = setTimeout(release, 4000);
  window.addEventListener("pagehide", release, { once: true });
  window.navigation?.addEventListener("navigatesuccess", release, {
    once: true,
  });
  window[key] = release;
  document.adoptedStyleSheets.push(sheet);
}

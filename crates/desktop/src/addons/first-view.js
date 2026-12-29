// Bridge the first frame until the full adapter owns the page. Leave navigation,
// login prompts, forms and unknown layouts visible, even if injection fails.
function firstView() {
  const key = Symbol.for("gesus.first-view");
  if (window !== top || document.contentType !== "text/html" || window[key])
    return;
  const region =
    location.origin === "https://make.sjtu.edu.cn"
      ? 'main main > :is(section, div):has(a[href="/thdprint/upload"], a[href="/laser/upload"], h1.seq):not(:has(form, input, dialog, [role="dialog"]))'
      : ":is(#dashboard, #dashboard_page, #DashboardCard_Container, #dashboard_header_container, .ic-Dashboard):not(:has(#gesus-dashboard))";
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `@media screen { html:not(:has(input[type="password"])) ${region} { visibility: hidden !important } }`,
  );
  function release() {
    clearTimeout(timer);
    window.removeEventListener("pagehide", release);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (s) => s !== sheet,
    );
    delete window[key];
  }
  const timer = setTimeout(release, 4000);
  window.addEventListener("pagehide", release, { once: true });
  window[key] = release;
  document.adoptedStyleSheets.push(sheet);
}

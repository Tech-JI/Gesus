(() => {
  if (location.origin !== "https://v.sjtu.edu.cn") return;
  function upgrade() {
    if (!document.head) return;
    observer.disconnect();
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "upgrade-insecure-requests";
    document.head.append(policy);
  }
  const observer = new MutationObserver(upgrade);
  observer.observe(document, { childList: true, subtree: true });
  upgrade();
})();

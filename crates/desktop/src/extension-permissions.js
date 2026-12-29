(async () => {
  // This expression only runs in the dedicated chrome://extensions view.
  // management reports actual permissions, not every optional manifest entry.
  const [info, grants] = await Promise.all([
    chrome.developerPrivate.getExtensionsInfo({
      includeDisabled: true,
      includeTerminated: true,
    }),
    chrome.management.getAll(),
  ]);
  const installed = new Map(grants.map((item) => [item.id, item]));
  return info
    .filter(
      (item) => item.type === "EXTENSION" && item.location !== "COMPONENT",
    )
    .map((item) => {
      const grant = installed.get(item.id);
      const hosts = item.permissions?.runtimeHostPermissions;
      const sites = new Set(grant?.hostPermissions);
      if (hosts?.hostAccess === "ON_CLICK") sites.clear();
      for (const { host, granted } of hosts?.hosts ?? []) {
        if (granted) sites.add(host);
        else sites.delete(host);
      }
      return {
        id: item.id,
        name: item.name,
        version: item.version,
        state: item.state,
        path: item.location === "UNPACKED" ? item.path : undefined,
        granted: grant?.permissions,
        granted_sites: grant && [...sites],
      };
    });
})();

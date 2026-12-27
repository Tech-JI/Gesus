async (id, enableDeveloperMode) => {
  const manager = chrome.developerPrivate;
  const find = async () =>
    (
      await manager.getExtensionsInfo({
        includeDisabled: true,
        includeTerminated: true,
      })
    ).find((item) => item.id === id);
  const status = ({ name, version, state }) => ({ name, version, state });
  try {
    const current = await find();
    if (current) return { existing: true, ...status(current) };
    const profile = await manager.getProfileConfiguration();
    if (!profile.canLoadUnpacked) return { blocked: true };
    if (!profile.inDeveloperMode) {
      if (!enableDeveloperMode || profile.isDeveloperModeControlledByPolicy)
        return { blocked: true };
      await manager.updateProfileConfiguration({ inDeveloperMode: true });
    }
    const issue = await manager.loadUnpacked({ failQuietly: true });
    if (issue) return { error: issue.error || String(issue) };
    const item = await find();
    return item ? status(item) : {};
  } catch (error) {
    return { error: String(error) };
  }
};

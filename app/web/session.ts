// Read the native session before the shared shell initialises its profile.
export const incognito = window.Gesus?.isPrivate?.() === true;
document.documentElement.toggleAttribute("data-incognito", incognito);

export const THEME_KEY = 'vetos-theme';

/** Runs before first paint, so someone who chose dark never sees a white flash. Light is the default. */
export const themeScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}})()`;

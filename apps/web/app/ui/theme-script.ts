export const themeKey = "stylenome-theme";

/** Runs before the first paint so a dark visitor never sees a light flash. */
export const themeScript = `(function(){var t;try{t=localStorage.getItem("${themeKey}")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;

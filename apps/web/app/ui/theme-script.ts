export const themeKey = "stylenome-theme";
/** A chosen preset or custom palette, with its derived color tokens. */
export const customKey = "stylenome-custom-theme";

/** Runs before the first paint so a dark visitor never sees a light flash. */
export const themeScript = `(function(){var t,c,d=document.documentElement;try{t=localStorage.getItem("${themeKey}");c=JSON.parse(localStorage.getItem("${customKey}"))}catch(e){}if(c&&c.vars&&(c.base==="light"||c.base==="dark")){t=c.base;for(var k in c.vars)if(/^--[a-z-]+$/.test(k)&&/^#[0-9a-f]{6,8}$/i.test(c.vars[k]))d.style.setProperty(k,c.vars[k]);d.dataset.custom=""}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.dataset.theme=t})()`;

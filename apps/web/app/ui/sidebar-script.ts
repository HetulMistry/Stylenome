/** Sets the rail width before the server-rendered sidebar can paint. */
export const sidebarScript = `  try {
    const width = Number(localStorage.getItem("stylenome.sidebar.width"));
    if (width >= 232 && width <= 360)
      document.documentElement.style.setProperty("--expanded-width", width + "px");
    if (localStorage.getItem("stylenome.sidebar") === "collapsed") {
      document.documentElement.setAttribute("data-sidebar-collapsed", "");
    }
  } catch {
    // Use the expanded layout if storage is blocked.
  }`;

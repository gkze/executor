export const insetTitlebar = process.platform === "darwin";
export const titlebarHeight = 48;
// external: macOS does not report the window controls' size; this width was measured in the window.
const windowControls = { left: 18, width: 60, height: 14 };
const windowControlsTop = (titlebarHeight - windowControls.height) / 2;

export const titlebarProperties = {
  "--desktop-titlebar-height": `${titlebarHeight}px`,
  "--desktop-controls-end": `${windowControls.left + windowControls.width}px`,
  "--desktop-controls-bottom": `${windowControlsTop + windowControls.height}px`,
};

export const titlebarOptions = insetTitlebar
  ? {
      titleBarStyle: "hidden" as const,
      trafficLightPosition: { x: windowControls.left, y: windowControlsTop },
    }
  : {};

let answer: boolean | undefined;

/** Whether this browser can draw 3D; asked once, the test context is released at once. */
export function hasWebGL(): boolean {
  if (answer === undefined) {
    try {
      const context = document.createElement('canvas').getContext('webgl2');
      answer = context !== null;
      context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      answer = false;
    }
  }
  return answer;
}

/** A choice between the flat and the 3D view, kept in this browser. */
export function savedView(key: string): boolean {
  try { return localStorage.getItem(key) === '3d'; } catch { return false; }
}

export function saveView(key: string, is3d: boolean) {
  try { localStorage.setItem(key, is3d ? '3d' : '2d'); } catch { /* private mode: the choice lasts until the page closes */ }
}

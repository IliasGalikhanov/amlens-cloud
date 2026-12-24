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

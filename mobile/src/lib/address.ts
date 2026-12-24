/** "192.168.1.70" -> "http://192.168.1.70:8090"; null when it cannot be an address. */
export function parseAddress(typed: string): string | null {
  const match = /^(https?:\/\/)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?\/*$/i.exec(typed.trim());
  if (!match) return null;
  const [, scheme = 'http://', host, port] = match;
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
  // A full https address is a real site on its usual port, the rest is the laptop.
  const end = port ? `:${port}` : scheme.toLowerCase() === 'https://' ? '' : ':8090';
  return `${scheme}${host}${end}`.toLowerCase();
}

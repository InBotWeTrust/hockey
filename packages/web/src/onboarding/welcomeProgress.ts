export type WelcomeProgress = 'invitation';
const key = (owner: string) => 'hockey.amateur.welcome.v1:' + owner;

export function readWelcome(owner: string): WelcomeProgress | null {
  try {
    const value = localStorage.getItem(key(owner));
    if (value === 'locker' || value === 'invitation') return 'invitation';
  } catch {
    /* Storage is optional in private browsing. */
  }
  return null;
}

export function saveWelcome(owner: string, value: WelcomeProgress | null) {
  try {
    if (value === null) localStorage.removeItem(key(owner));
    else localStorage.setItem(key(owner), value);
  } catch {
    /* The gate retains the invitation in memory. */
  }
}

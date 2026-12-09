import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../features/auth/AuthProvider.tsx';
import { roleLabel } from '../shared/lib/labels.ts';

/** The signed-in person: an initial in a circle, details and sign-out in a small popover. */
export function UserMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  if (!user) return null;
  return (
    <div className="user-menu glass-pill" ref={root}>
      <button
        type="button" className="user-menu__button" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="user-menu__avatar" aria-hidden="true">{user.email[0]?.toUpperCase()}</span>
        <span className="user-menu__role">{roleLabel[user.role]}</span>
      </button>
      {open && (
        <div id={panelId} className="user-menu__panel">
          <p className="user-menu__email">{user.email}</p>
          <p className="muted">{roleLabel[user.role]}</p>
          <button type="button" className="button user-menu__signout" onClick={() => signOut()}>Выйти</button>
        </div>
      )}
    </div>
  );
}

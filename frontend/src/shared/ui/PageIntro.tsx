import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import './ui.css';

export interface IntroFact {
  label: string;
  value: ReactNode;
  tone?: 'approve' | 'review' | 'decline' | 'neutral';
}

/**
 * What a section is about, as a card rather than a grey paragraph: an icon,
 * one or two sentences, and the few numbers that frame the screen.
 */
export function PageIntro({ icon, children, facts = [] }: { icon: IconName; children: ReactNode; facts?: IntroFact[] }) {
  return (
    <section className="page-intro" aria-label="О разделе">
      <span className="page-intro__icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <p className="page-intro__text">{children}</p>
      {facts.length > 0 && (
        <dl className="page-intro__facts">
          {facts.map((fact) => (
            <div key={fact.label} className={`page-intro__fact page-intro__fact--${fact.tone ?? 'neutral'}`}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

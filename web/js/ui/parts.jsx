// Small building blocks shared by the screens.
import { createElement } from 'react';
import { ICONS } from './icons.js';
import { useAction } from './context.js';
import { fill } from './helpers.js';
import { render as sentence } from 'voai-core/templates.js';

export function Icon({ name, size = 24, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name].map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes }))}
    </svg>
  );
}

// A button that sends its `action` key to the app. Extra props (aria-*) pass through.
export function Button({ action, variant = 'secondary', children, ...rest }) {
  const onAction = useAction();
  return <button type="button" className={`btn ${variant}`} data-key={action} onClick={() => onAction(action)} {...rest}>{children}</button>;
}

export const Card = ({ children }) => <div className="card">{children}</div>;

export const Asked = ({ view, t }) => (view.asked ? <div className="asked">{fill(t.youAsked, { text: view.asked })}</div> : null);

// As in the design export, the medicine name is on the camera chip, not here.
export function Tiles({ view, t }) {
  if (!view.tiles) return null;
  const { expiry, expiryPrinted, count } = view.tiles;
  return (
    <dl className="tiles">
      <Tile label={t.expiryTile} value={expiry ?? t.notRead} detail={expiryPrinted} highlight />
      <Tile label={t.countTile} value={count ?? t.notCounted} />
    </dl>
  );
}

function Tile({ label, value, detail, highlight }) {
  return (
    <div className={`tile${highlight ? ' highlight' : ''}`}>
      <dt>{label}</dt>
      <dd>{value}{detail ? <span className="tile-detail">{detail}</span> : null}</dd>
    </div>
  );
}

export function RiskCard({ view, t }) {
  if (!view.risk) return null;
  return (
    <div className="card risk">
      <div className="risk-question">{sentence({ id: 'risk.question' }, view.lang)}</div>
      <div className="row">
        <Button action="yes" variant="primary big">{t.yes}</Button>
        <Button action="no_repeat" variant="secondary big">{t.noRepeat}</Button>
      </div>
      <div className="small">{t.repeatNote}</div>
    </div>
  );
}

export function MicBlock({ ui, t, paused = false }) {
  const onAction = useAction();
  const status = paused ? t.stillListening : ui.partial ? fill(t.heard, { text: ui.partial }) : ui.muted ? t.muted : t.waiting;
  return (
    <>
      <button type="button" className="mic-button" data-key="mic" aria-label={paused ? t.pausedBody : t.micLabel} onClick={() => onAction(paused ? 'continue' : 'mic')}>
        <Icon name={paused ? 'pause' : 'mic'} size={110} />
      </button>
      <div className="status" role="status">{status}</div>
    </>
  );
}

// One filled dot for each attempt used.
export const Dots = ({ view }) => (
  <div className="dots" aria-hidden="true">
    {Array.from({ length: view.attempts }, (_, index) => <span key={index} className={index < view.attempt ? 'filled' : ''} />)}
  </div>
);

export function Toggle({ id, title, hint, on, t, children }) {
  const onAction = useAction();
  return (
    <div className="setting">
      <div>
        <div className="setting-title" id={`${id}-title`}>{title}</div>
        <div className="setting-hint">{hint}</div>
        {children}
      </div>
      <button type="button" className={`toggle${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-labelledby={`${id}-title`} data-key={id} onClick={() => onAction(id)}>
        <span className="knob" />
        <span className="sr-only">{on ? t.on : t.off}</span>
      </button>
    </div>
  );
}

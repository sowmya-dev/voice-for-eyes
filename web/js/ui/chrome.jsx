// The parts around the screens: header, navigation line and the camera buttons.
import { useSelector } from 'react-redux';
import { useAction, useT } from './context.js';
import { Button, Icon } from './parts.jsx';

const HOME = new Set(['1', '1b', '5d']);

export function Header() {
  const screen = useSelector((state) => state.view.screen);
  const onAction = useAction();
  const t = useT();
  if (screen === '6') {
    return (
      <div className="title-row">
        <button type="button" className="back-button" aria-label={t.back} data-key="back" onClick={() => onAction('back')}><Icon name="back" size={28} /></button>
        <h1>{t.settings}</h1>
      </div>
    );
  }
  return (
    <>
      <div className="wordmark">VoAI {HOME.has(screen) ? null : <span className="wordmark-sub">{t.subtitle}</span>}</div>
      <button type="button" className="pill" data-key="open_settings" onClick={() => onAction('open_settings')}>{t.settings}</button>
    </>
  );
}

export function Nav() {
  const screen = useSelector((state) => state.view.screen);
  const t = useT();
  if (HOME.has(screen)) return <div className="hint">{t.hintHome}</div>;
  return (
    <>
      <Button action="back" variant="outline">{`‹ ${t.back}`}</Button>
      {screen === '6' ? null : <Button action="start_over" variant="primary">{t.startOver}</Button>}
      <div className="hint">{t.hintBack}</div>
    </>
  );
}

export function Controls() {
  const torchOn = useSelector((state) => state.ui.torchOn);
  const muted = useSelector((state) => state.ui.muted);
  const onAction = useAction();
  const t = useT();
  return (
    <>
      <button type="button" className="btn control" data-key="torch" aria-pressed={torchOn} onClick={() => onAction('torch')}><Icon name="torch" />{torchOn ? t.torchOnLabel : t.torch}</button>
      <button type="button" className="btn control" data-key="mute" aria-pressed={muted} onClick={() => onAction('mute')}><Icon name={muted ? 'micOff' : 'mic'} />{muted ? t.unmute : t.mute}</button>
      <Button action="back_to_answer" variant="control phone-only">{t.backToAnswer}</Button>
    </>
  );
}

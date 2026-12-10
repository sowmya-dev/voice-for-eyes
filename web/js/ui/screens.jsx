// One component per screen of the design export. Each draws only its `view`, `ui` and strings `t`.
import { useSelector } from 'react-redux';
import { useT } from './context.js';
import { fill, countRequestTitle, serviceRows } from './helpers.js';
import { Asked, Button, Card, Dots, Icon, MicBlock, RiskCard, Tiles, Toggle } from './parts.jsx';
import { render as sentence } from 'voai-core/templates.js';

const Said = ({ view }) => <div className="spoken">{view.spoken}</div>;
const CleanNote = ({ t }) => <div className="card note">{t.cleanNote}</div>;

function Home({ ui, t }) {
  return (
    <>
      <MicBlock ui={ui} t={t} />
      <Button action="mute" variant="secondary small-button" aria-pressed={ui.muted}>{ui.muted ? t.unmute : t.mute}</Button>
    </>
  );
}

function Finishing({ ui, t }) {
  return (
    <>
      <div className="card soft centred"><div className="lead">{t.finishTitle}</div><div className="sub">{t.finishBody}</div></div>
      <MicBlock ui={ui} t={t} />
    </>
  );
}

function Paused({ view, ui, t }) {
  return (
    <>
      <div className="card soft centred"><div className="lead">{sentence({ id: 'paused' }, view.lang)}</div><div className="sub">{t.pausedBody}</div></div>
      <MicBlock ui={ui} t={t} paused />
      <div className="row narrow">
        <Button action="continue" variant="primary big">{t.continue}</Button>
        <Button action="start_over" variant="secondary big">{t.startOver}</Button>
      </div>
    </>
  );
}

function Reading({ view, t }) {
  return (
    <>
      <Asked view={view} t={t} />
      <h1 role="status">{t.reading}</h1>
      <Card><div className="lead">{t.readingHint}</div></Card>
      <CleanNote t={t} />
    </>
  );
}

const WAVEFORM = [30, 70, 46, 84, 54, 78, 36, 64, 28];

function NoisySpeech({ view, t }) {
  return (
    <>
      <h1>{t.heardTitle}</h1>
      <div className="card waveform" aria-hidden="true">{WAVEFORM.map((height) => <span key={height} style={{ height: `${height}px` }} />)}</div>
      <Card><div className="caps">{t.voaiSays}</div><Said view={view} /></Card>
      <ol className="steps">
        {[t.step1, t.step2, t.step3].map((text, index) => (
          <li key={text} className={index < view.step ? 'done' : ''}><span className="step-number">{index + 1}</span>{text}</li>
        ))}
      </ol>
      <Tiles view={view} t={t} />
    </>
  );
}

function Answer({ view, t }) {
  return (
    <>
      <Asked view={view} t={t} />
      <Card><Said view={view} /></Card>
      <Tiles view={view} t={t} />
      {view.tiles ? <div className="note">{t.labelNote}</div> : null}
      <RiskCard view={view} t={t} />
    </>
  );
}

function Warning({ view, t }) {
  const emergency = view.tone === 'emergency';
  return (
    <>
      <Asked view={view} t={t} />
      <div className="alert">
        <div className="alert-label"><Icon name="warning" size={32} />{emergency ? t.emergencyLabel : t.expiredLabel}</div>
        <div className="alert-text">{view.spoken}</div>
      </div>
      {view.dial ? <a className="btn primary big call" href={`tel:${view.dial}`} data-key="call">{t.call108}</a> : null}
      {emergency ? null : <div className="note">{t.expiredNote}</div>}
      <Tiles view={view} t={t} />
      <RiskCard view={view} t={t} />
    </>
  );
}

function RetryButtons({ view, t }) {
  if (view.final || countRequestTitle(view, t)) return null;
  return (
    <div className="row">
      <Button action="take_photo" variant="primary big">{t.takePhoto}</Button>
      <Button action="later" variant="secondary big">{t.comeBackLater}</Button>
    </div>
  );
}

function CannotRead({ view, t }) {
  const request = countRequestTitle(view, t);
  return (
    <>
      <h1>{request ?? t.cantReadTitle}</h1>
      <Card><Said view={view} /></Card>
      {request ? null : <CleanNote t={t} />}
      <RetryButtons view={view} t={t} />
    </>
  );
}

function AnotherSide({ view, t }) {
  return (
    <>
      <h1>{view.final ? t.checkTitle : t.anotherSideTitle}</h1>
      <Card><Said view={view} /></Card>
      <Card>
        <Dots view={view} />
        {view.final ? null : <div className="small">{fill(t.attemptOf, { n: view.attempt, max: view.attempts })}</div>}
      </Card>
      <RetryButtons view={view} t={t} />
    </>
  );
}

function Photo({ view, t }) {
  return (
    <>
      <h1>{t.holdStillTitle}</h1>
      <Card><Said view={view} /><div className="lead">{t.photoHint}</div></Card>
      <Dots view={view} />
      <div className="small">{fill(t.attemptOf, { n: view.attempt, max: view.attempts })}</div>
    </>
  );
}

function Settings({ ui, t }) {
  const { speechRate: rate, cloudHelp, alwaysListening, torchAtStart } = ui.settings;
  return (
    <>
      <section className="card settings-card">
        <div className="speed-head"><div className="setting-title">{t.speed}</div><div className="speed-value">{`${rate.toFixed(2).replace(/0$/, '')}×`}</div></div>
        <div className="speed-row">
          <Button action="slower" variant="secondary square" aria-label={t.slower}>−</Button>
          <div className="track" aria-hidden="true"><div style={{ width: `${((rate - 0.5) / 1) * 100}%` }} /></div>
          <Button action="faster" variant="secondary square" aria-label={t.faster}>+</Button>
        </div>
        <Button action="sample" variant="outline big">{t.hearSample}</Button>
      </section>
      <section className="card settings-card">
        <Toggle id="cloudHelp" title={t.cloudHelp} hint={t.cloudHint} on={cloudHelp} t={t}>
          {ui.keyNotSet ? <div className="notice" role="status">{t.keyNotSet}</div> : null}
        </Toggle>
        <Toggle id="alwaysListening" title={t.alwaysListening} hint={t.alwaysHint} on={alwaysListening} t={t} />
        <Toggle id="torchAtStart" title={t.torchAtStart} hint={t.torchHint} on={torchAtStart} t={t} />
      </section>
      <section className="card settings-card" aria-labelledby="services-title">
        <div className="setting-title" id="services-title">{t.services}</div>
        {serviceRows(ui.health, t).map(({ name, state }) => (
          <div className="setting" key={name}><div className="setting-hint">{name}</div><div>{state}</div></div>
        ))}
      </section>
    </>
  );
}

const BY_SCREEN = { 1: Home, '1b': Finishing, '5d': Paused, reading: Reading, 2: NoisySpeech, 3: Answer, 4: Warning, 5: CannotRead, '5b': AnotherSide, '5c': Photo, 6: Settings };
const WITHOUT_CAMERA_BUTTON = new Set(['1', '1b', '5d', '6']);

// Picks the screen for the View, with the notices above it and the "show camera" button below it on phones.
export function Assistant() {
  const view = useSelector((state) => state.view);
  const ui = useSelector((state) => state.ui);
  const t = useT();
  const Screen = BY_SCREEN[view.screen];
  return (
    <>
      <Notices keys={ui.notices} t={t} />
      <Screen view={view} ui={ui} t={t} />
      {WITHOUT_CAMERA_BUTTON.has(view.screen) ? null : <Button action="show_camera" variant="secondary phone-only">{t.showCamera}</Button>}
    </>
  );
}

export function Notices({ keys, t }) {
  return keys.map((key) => <div className="notice" role="status" key={key}>{t[key]}</div>);
}

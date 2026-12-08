// Mounts the React screens into the static page. The camera pane, the live regions and the overlay are not here (see shell.js).
import { Component, StrictMode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Provider, useSelector } from 'react-redux';
import { UiContext } from './context.js';
import { store, takeFocusKey } from './store.js';
import { Assistant } from './screens.jsx';
import { Controls, Header, Nav } from './chrome.jsx';

// A fault in one region shows a short message there; the camera and the voice keep running.
// shortcut: the message is English only, add it to strings.json when the wording is reviewed in every language.
export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    return this.state.failed ? <p role="alert">Something went wrong on this screen. Say &ldquo;start over&rdquo; to try again.</p> : this.props.children;
  }
}

const Region = ({ id, children }) => createPortal(<ErrorBoundary>{children}</ErrorBoundary>, document.getElementById(id));

// A redraw can replace the button that had focus; the app records its key before publishing, and it is focused again here.
function KeepFocus() {
  const view = useSelector((state) => state.view);
  const ui = useSelector((state) => state.ui);
  useEffect(() => {
    const key = takeFocusKey();
    if (key && document.activeElement?.dataset?.key !== key) document.querySelector(`[data-key="${key}"]`)?.focus();
  }, [view, ui]);
  return null;
}

export function App({ onAction, strings }) {
  return (
    <StrictMode>
      <Provider store={store}>
        <UiContext.Provider value={{ onAction, strings }}>
          <Region id="header"><Header /></Region>
          <Region id="assistant"><Assistant /></Region>
          <Region id="nav"><Nav /></Region>
          <Region id="controls"><Controls /></Region>
          <KeepFocus />
        </UiContext.Provider>
      </Provider>
    </StrictMode>
  );
}

export function mountUi(props) {
  // Everything is drawn through portals into the page's own regions; this element only anchors the root.
  createRoot(document.getElementById('react-root')).render(<App {...props} />);
}
